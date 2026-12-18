import { SessionFailed } from '@earendil-works/pi-durable';
import { createAgentSlotClient, managedSessionName, SESSION_SLOT_WAKE_URL } from '@mechane/agent-slot';
import { openControlStore } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { capturePromise, serialCalls } from '@mechane/utilities';
import { Redacted } from 'effect';
import { fingerprint } from '../actor/state.ts';
import type { InstalledWorkerScheduler, RuntimeBindings } from '../actor/types.ts';
import { loadRuntimeConfiguration, resolveRuntimeEnvironment } from '../config.ts';
import { writeActorOperationFailure } from '../output/write-actor-diagnostic.ts';
import { assertManagedBudgetModels } from './budget-models.ts';
import { inspectManagedCalls } from './call-diagnostics.ts';
import { createManagedAgentRuntime } from './client.ts';
import { startManagedSessionEngine } from './engine.ts';
import type { ManagedAgentEngine } from './engine.ts';
import { managedActorUrl, managedInspectionUrl } from './identity.ts';
import { runManagedOperation } from './operations.ts';
import type { ProgramAuthor } from './program-tool.ts';
import type { ManagedAgentScope, ManagedEvent, ManagedSessionMutation, ManagedWireObject } from './protocol.ts';
import { runManagedReadOperation } from './read-operations.ts';
import { serveHeldCancellation } from './session-mutation.ts';
import { createSessionObserver } from './session-observer.ts';
import { openManagedSessionReader } from './session-reader.ts';
import type { ManagedSessionReader } from './session-reader.ts';
import { resolveSessionRequest, sessionRequestFailure } from './session-route.ts';
import { openManagedSessionMeta, sessionMissing } from './store/session-meta.ts';
import type { SessionMeta } from './store/session-meta.ts';

type SessionRequest = Awaited<ReturnType<typeof resolveSessionRequest>>;

function scopedDelegate(bindings: RuntimeBindings, scope: ManagedAgentScope) {
  return function delegate(agentId: string) {
    return createManagedAgentRuntime(bindings.SESSIONS, { workspaceId: scope.workspaceId, agentId });
  };
}

type OpenHostInput = {
  readonly state: DurableObjectState;
  readonly bindings: RuntimeBindings;
  readonly scheduleInstalled: InstalledWorkerScheduler;
  readonly authorProgram: ProgramAuthor;
};

/** Single-session Durable Object host owning one unprefixed native `pi-durable` Harness. */
export function openManagedSessionHost({ state, bindings, scheduleInstalled, authorProgram }: OpenHostInput) {
  const metaStore = openManagedSessionMeta(state.storage);
  const calls = serialCalls();
  const source = new EventTarget();
  const slotWakes = new EventTarget();
  const retired = new AbortController();
  const deletedListeners = new Set<(event: ManagedEvent) => void>();

  function notifyDeleted(event: ManagedEvent): void {
    for (const listener of deletedListeners) {
      listener(event);
    }
  }

  function subscribeDeleted(listener: (event: ManagedEvent) => void, signal: AbortSignal): void {
    if (signal.aborted) {
      return;
    }

    deletedListeners.add(listener);
    signal.addEventListener('abort', () => deletedListeners.delete(listener), { once: true });
  }

  const cached: { engine?: ManagedAgentEngine; services?: ReturnType<typeof initializeServices>; generation?: number } =
    {};
  const counters = { streams: 0, isPumpScheduled: false };
  const observer = createSessionObserver(readObserved);

  function slotClient(scope: ManagedAgentScope) {
    return createAgentSlotClient({ namespace: bindings.AGENT_SLOTS, scope });
  }

  async function initializeServices() {
    const environment = await resolveRuntimeEnvironment({ environment: bindings });
    const configuration = loadRuntimeConfiguration({ environment });

    async function withControl<T>(operation: (store: ControlStore) => Promise<T>): Promise<T> {
      const store = await openControlStore({
        databaseUrl: Redacted.value(configuration.databaseUrl),
        keyring: Redacted.value(configuration.credentialKeyring),
        maxConnections: configuration.maxConnections,
      });

      try {
        return await operation(store);
      } finally {
        await store.close();
      }
    }

    const wakeInstalledSession = scheduleInstalled({ configuration, sessions: bindings.SESSIONS, execution: state });

    return { configuration, withControl, wakeInstalledSession, authorProgram };
  }

  async function loadServices() {
    cached.services ??= initializeServices().catch((error: unknown) => {
      delete cached.services;
      throw error;
    });

    return await cached.services;
  }

  async function openEngine(meta: SessionMeta): Promise<ManagedAgentEngine> {
    if (cached.engine === undefined) {
      const services = await loadServices();
      const slots = slotClient(meta.scope);
      const generation = await metaStore.nextGeneration();

      await slots.recoverInstance(meta.id, generation);
      cached.generation = generation;

      function wake(): void {
        if (retired.signal.aborted || cached.generation !== generation) {
          return;
        }

        source.dispatchEvent(new Event('change'));
        state.waitUntil(metaStore.wake());
      }

      const doName = managedSessionName({ workspaceId: meta.scope.workspaceId, id: meta.id });

      cached.engine = await startManagedSessionEngine({
        storage: await metaStore.openStorage(),
        scope: meta.scope,
        ...services,
        localId: meta.id,
        publicSessionId: meta.publicId,
        waitUntil: (pending: Promise<void>) => state.waitUntil(pending),
        wake,
        identitySlot: slots.forSession({
          holderId: meta.id,
          sessionId: meta.publicId,
          doName,
          generation,
          reportFailure: writeActorOperationFailure,
          wakes: slotWakes,
        }),
        sealErasure: async (target: string, mutation?: ManagedSessionMutation) => {
          if (target !== meta.id) {
            throw new Error('Managed session erasure crossed an execution boundary');
          }

          if (mutation === undefined) {
            await metaStore.seal(null);

            return;
          }

          await metaStore.seal(await fingerprint(mutation));
        },
        onSessionDeleted: notifyDeleted,
        delegate: scopedDelegate(bindings, meta.scope),
      });

      await observer.open(cached.engine);
    }

    return cached.engine;
  }

  async function closeEngine(): Promise<void> {
    delete cached.generation;

    observer.close();

    try {
      await cached.engine?.close();
    } finally {
      delete cached.engine;
    }
  }

  async function serialize<T>(operation: () => Promise<T>, isPassive = false): Promise<T> {
    const pending = calls.run({
      run: async () => {
        try {
          return await operation();
        } catch (failure) {
          if (!isPassive && failure instanceof SessionFailed && cached.engine !== undefined) {
            await metaStore.wake();
            await closeEngine();
          }

          throw failure;
        }
      },
    });

    state.waitUntil(capturePromise({ promise: pending }));

    return await pending;
  }

  async function withReader<T>(
    meta: SessionMeta,
    operation: (reader: ManagedSessionReader) => Promise<T>,
    isPassive = false,
  ): Promise<T> {
    if (retired.signal.aborted) {
      return sessionMissing();
    }

    if (cached.engine !== undefined) {
      return await operation(cached.engine);
    }

    const reader = openManagedSessionReader({
      storage: await metaStore.openStorage(isPassive),
      workspaceId: meta.scope.workspaceId,
      withControl: async (access) => {
        const services = await loadServices();

        return await services.withControl(access);
      },
    });

    try {
      return await operation(reader);
    } finally {
      await reader.close();
    }
  }

  async function readObserved<T>(operation: (reader: ManagedSessionReader) => Promise<T>): Promise<T> {
    return await serialize(async () => {
      const meta = await metaStore.read();

      if (meta === undefined || meta.state !== 'live') {
        return sessionMissing();
      }

      return await withReader(meta, operation);
    });
  }

  async function retire(meta: SessionMeta): Promise<void> {
    retired.abort();
    await closeEngine();
    await slotClient(meta.scope).remove(meta.id);
    await metaStore.erase();
  }

  async function pump({ isAlarm }: { readonly isAlarm: boolean }): Promise<void> {
    await serialize(async () => {
      counters.isPumpScheduled = false;

      const row = isAlarm ? await metaStore.due() : await metaStore.read();

      if (row == null || row.state === 'erased') {
        return;
      }

      if (row.state === 'sealed') {
        await retire(row);

        return;
      }

      const owner = await openEngine(row);
      const at = await owner.pump();

      source.dispatchEvent(new Event('change'));

      const after = await metaStore.read();

      if (after?.state === 'sealed') {
        await retire(after);

        return;
      }

      const isIdle = at === null && after?.revision === row.revision;

      if (isIdle && (await owner.canPark())) {
        await closeEngine();
        await metaStore.finish({ revision: row.revision, at: null });

        return;
      }

      await metaStore.finish({ revision: row.revision, at });
    });
  }

  function schedulePump(): void {
    if (!counters.isPumpScheduled && !retired.signal.aborted) {
      counters.isPumpScheduled = true;

      state.waitUntil(pump({ isAlarm: false }));
    }
  }

  function holdStream(isStream: boolean): () => void {
    const held = { active: isStream };

    if (held.active) {
      counters.streams += 1;
    }

    return () => {
      if (!held.active) {
        return;
      }

      held.active = false;
      counters.streams -= 1;

      if (cached.engine !== undefined && counters.streams === 0) {
        schedulePump();
      }
    };
  }

  async function serveLive(row: SessionMeta, { route, ...operation }: SessionRequest, signal: AbortSignal) {
    if (route.cancellation !== undefined) {
      const { withControl, configuration } = await loadServices();
      const services = { arm: metaStore.armCancellation, withReader, withControl, openEngine, schedulePump };
      const forwardMetadata = configuration.model.credentials.forwardMetadata;
      function validateBudgetModels(agent: ManagedWireObject) {
        assertManagedBudgetModels(configuration, agent);
      }

      const host = { ...services, forwardMetadata, validateBudgetModels };
      return await serveHeldCancellation({ host, row, input: route.cancellation });
    }

    const onStreamClose = holdStream(route.isStream === true);

    try {
      if (route.isWrite) {
        const engine = await openEngine(row);

        return await runManagedOperation({ ...operation, engine });
      }

      return await withReader(
        row,
        async (reader) =>
          await runManagedReadOperation({
            ...operation,
            delegate: scopedDelegate(bindings, operation.scope),
            reader,
            observe: observer.observe,
            source,
            signal: AbortSignal.any([signal, retired.signal]),
            subscribeDeleted,
            onStreamClose,
          }),
      );
    } catch (failure) {
      onStreamClose();

      throw failure;
    } finally {
      const after = await metaStore.read();

      if (after?.state === 'sealed') {
        await retire(after);
      } else if (route.isWrite) {
        schedulePump();
      }
    }
  }

  async function fetch(request: Request): Promise<Response> {
    if (request.url === SESSION_SLOT_WAKE_URL && request.method === HttpMethod.Post) {
      slotWakes.dispatchEvent(new Event('wake'));

      if (cached.engine === undefined) {
        schedulePump();
      }

      return new Response(null, { status: HttpStatusCode.NoContent });
    }

    const isPassive = request.url === managedInspectionUrl;

    if (request.method !== HttpMethod.Post || (!isPassive && request.url !== managedActorUrl)) {
      return new Response(null, { status: HttpStatusCode.NotFound });
    }

    try {
      const resolved = await resolveSessionRequest({ state, bindings, request });
      const { scope, method, input, route } = resolved;
      const guarded = isPassive || route.cancellation !== undefined;

      return await serialize(async () => {
        const row = await metaStore.admit({ scope, route });

        if (row.state !== 'live') {
          if (!guarded && row.state === 'sealed') {
            await retire(row);
          }

          if (route.terminal !== undefined && route.terminal.receipt === row.receipt) {
            return Response.json(route.terminal.result);
          }

          return sessionMissing();
        }

        if (isPassive) {
          const delegate = scopedDelegate(bindings, scope);

          return await withReader(
            row,
            (reader) => inspectManagedCalls({ reader: reader.harness, meta: row, delegate, method, input }),
            isPassive,
          );
        }

        return await serveLive(row, resolved, request.signal);
      }, guarded);
    } catch (failure) {
      return sessionRequestFailure(failure);
    }
  }

  return { fetch, alarm: () => pump({ isAlarm: true }) };
}
