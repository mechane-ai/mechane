import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import type { Context } from '@earendil-works/chord/context';
import { configure, Harness } from '@earendil-works/pi-durable';
import type { Storage, Tx } from '@earendil-works/pi-durable';
import type { ManagedIdentitySlot } from '@mechane/agent-slot';
import { createManagedModels, failManagedRequest, pinnedModelSettings } from '@mechane/model-gateway';
import { KeyUnrecognized } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { serialCalls } from '@mechane/utilities';
import type { InstalledWorkerWake, WithControl } from '../actor/types.ts';
import type { RuntimeConfiguration } from '../config.ts';
import { destroySessionWorkspace } from '../tools/managed-sandbox-work.ts';
import { acceptInputs, preflightManagedEvents } from './admission.ts';
import { advanceManagedFocus } from './advance-focus.ts';
import { assertManagedBudgetModels } from './budget-models.ts';
import { resumeManagedBudget } from './budget-resume.ts';
import { advanceDelegations } from './delegation/dispatch.ts';
import type { ResolveDelegationTarget } from './delegation/dispatch.ts';
import { eraseDelegatedChildren } from './delegation/retire.ts';
import { encodeCoordinatorRoster } from './delegation/roster.ts';
import { openNativeLifetime } from './engine-lifetime.ts';
import { managedWakeDeadline } from './engine-wake.ts';
import { createExecutionGate } from './execution-gate.ts';
import { claimWakeCommand } from './exo-command.ts';
import { transition } from './lifecycle.ts';
import { admittedModelSpan, currentExecution, dispatchModel } from './model-dispatch.ts';
import { managedModelSpans } from './model-spans.ts';
import { hydrateNativeCompaction } from './native-compaction.ts';
import { dispatchControl } from './native-dispatch.ts';
import type { ManagedToolCall } from './pi-tools.ts';
import { createGenerationRegistry } from './preview-output.ts';
import type {
  ManagedAgentScope,
  ManagedEvent,
  ManagedExoWake,
  ManagedSessionMutation,
  ManagedSessionOpen,
  ManagedSessionSend,
  ManagedSessionThreadReference,
  ManagedWireObject,
} from './protocol.ts';
import { ActiveNativeSessions, choose, Sessions, sessionState } from './scheduler.ts';
import { createSessionExtensions } from './session-extension.ts';
import { createManagedSessionLifecycle } from './session-lifecycle.ts';
import { createManagedSessionView } from './session-view.ts';
import { registerManagedPrimary } from './thread-registration.ts';
import { abortRetiredFocus } from './thread-retirement.ts';
import { archiveManagedSessionThreads, archiveManagedThread } from './threads.ts';
import { managedToolPermission } from './tools/auto-policy.ts';
import { managedUsageProjector } from './usage-projection.ts';
import { reconcileWorkerDemand } from './worker-demand.ts';

type StartOptions = {
  readonly storage: Storage;
  readonly localId: string;
  readonly publicSessionId: string;
  readonly scope: ManagedAgentScope;
  readonly configuration: RuntimeConfiguration;
  readonly identitySlot: ManagedIdentitySlot;
  readonly sealErasure: (sessionId: string, mutation?: ManagedSessionMutation) => Promise<void>;
  readonly onSessionDeleted?: ((event: ManagedEvent) => void) | undefined;
  readonly withControl: WithControl;
  readonly wake: () => void;
  readonly wakeInstalledSession: InstalledWorkerWake;
  readonly waitUntil: (pending: Promise<void>) => void;
  readonly delegate?: ResolveDelegationTarget;
};

const PUMP_MAX_STEP_COUNT = 32;

export async function startManagedSessionEngine(options: StartOptions) {
  const pumps = serialCalls();
  const unbudgetedSessions = new Set<string>();
  const identity = createExecutionGate(options.identitySlot);
  const dispatch = dispatchControl(options.withControl, {
    workspaceId: options.scope.workspaceId,
    sessionId: options.publicSessionId,
  });

  const generations = createGenerationRegistry();

  const extensions = createSessionExtensions({
    generations,
    configuration: options.configuration,
    scope: options.scope,
    withControl: options.withControl,
    wake: options.wake,
    harness: (): Harness => harness,
    identity,
    dispatch,
    evaluate: evaluatePermission,
  });

  const modelSpans = managedModelSpans({
    generations,
    harness: (): Harness => harness,
    withControl: options.withControl,
    workspaceId: options.scope.workspaceId,
  });

  const beginModelSpan = admittedModelSpan(dispatch, modelSpans.begin);

  const models = createManagedModels({
    configuration: options.configuration,
    workspaceId: options.scope.workspaceId,
    withControl: options.withControl,
    beginModelSpan,
    hydrateCompaction: (input) => hydrateNativeCompaction(harness, input, context),
    withRequest: (providerSessionId, signal, run) =>
      dispatchModel({
        harness,
        web: options.configuration.managedWeb,
        localId: options.localId,
        wake: options.wake,
        isDispatchHeld: dispatch.isDispatchHeld,
        identity,
        providerSessionId,
        signal,
        run,
      }),
  });

  const harness: Harness = await Harness.open(
    options.storage,
    {
      models,
      registry: extensions.registry,
      settings: {
        toolExecution: 'sequential',
        afterFailedRun: 'keep',
        restartLimit: Number.POSITIVE_INFINITY,
        compaction: { backgroundTokens: 0 },
        retry: { enabled: true, maxRetries: 2, baseDelayMs: 1000 },
      },
      onWake: () => options.wake(),
    },
    context,
  );

  const lifetime = openNativeLifetime(harness, options.waitUntil);

  await modelSpans.recover();

  const flushUsage = managedUsageProjector({
    harness,
    workspaceId: options.scope.workspaceId,
    withControl: options.withControl,
  });

  const view = createManagedSessionView({
    harness,
    workspaceId: options.scope.workspaceId,
    withControl: options.withControl,
    flushUsage,
  });

  const lifecycle = createManagedSessionLifecycle({
    harness,
    workspaceId: options.scope.workspaceId,
    withControl: options.withControl,
    forwardMetadata: options.configuration.model.credentials.forwardMetadata,
    validateBudgetModels: (agent) => assertManagedBudgetModels(options.configuration, agent),
    destroyInstalledWorkspace: async (scope) => {
      const erased = await destroySessionWorkspace({ ...scope, sandbox: options.configuration.sandbox });

      if (!erased) {
        failManagedRequest(HttpStatusCode.Unavailable, 'Workspace erasure is still in progress.');
      }
    },
    eraseChildren: (sessionId) => eraseDelegatedChildren(harness, sessionId, options.delegate),
    sealErasure: options.sealErasure,
    onSessionDeleted: options.onSessionDeleted,
    resumeBudget: resumeManagedBudget,
  });

  for (const id of await ActiveNativeSessions.all(harness)) {
    const state = await harness.snapshot(Sessions, id, context);

    if (state !== undefined) {
      if (state.isUnbudgeted === true) {
        unbudgetedSessions.add(state.publicSessionId);
      }

      extensions.install(state, state);
    }
  }

  async function evaluatePermission(call: ManagedToolCall, toolContext: Context) {
    return await managedToolPermission({
      harness,
      call,
      context: toolContext,
      provider: {
        configuration: options.configuration,
        workspaceId: options.scope.workspaceId,
        withControl: options.withControl,
        beginModelSpan,
        current: async () => {
          const execution = await currentExecution(harness, options.configuration.managedWeb);

          if (execution.sessionId !== call.sessionId && execution.threadId !== call.sessionId) {
            throw new Error('The active conversation no longer owns this tool.');
          }

          return { ...execution, epoch: await identity.currentEpoch() };
        },
      },
    });
  }

  async function open(
    input: ManagedSessionOpen,
    publicSessionId = input.sessionId,
    admitOrigin?: (transaction: Tx) => Promise<void>,
  ) {
    const events = preflightManagedEvents(input.initialEvents, true);

    const instructions = [input.system, input.memoryInstructions ?? '', input.skillInstructions ?? '']
      .filter((value) => value.length > 0)
      .join('\n\n');

    const tools = JSON.stringify(input.tools);

    if (input.hasBudget === false) {
      unbudgetedSessions.add(publicSessionId);
    }

    const isBudgetReached = events.length > 0 && (await readBudgetScope(publicSessionId));

    await harness.commit(async (transaction) => {
      await admitOrigin?.(transaction);

      const state = await transaction.doc(Sessions, input.sessionId, null);

      if (state.id !== '') {
        if (
          state.publicSessionId !== publicSessionId ||
          state.threadId !== input.threadId ||
          state.runtimeMechId !== input.runtimeMechId
        ) {
          failManagedRequest(HttpStatusCode.Conflict, 'Session belongs to another execution');
        }

        return;
      }

      await registerManagedPrimary(transaction, input);

      const coordinator = encodeCoordinatorRoster(input);

      const projection = {
        publicSessionId,
        threadId: input.threadId,
        mcpServers: JSON.stringify(input.mcpServers ?? []),
        mcpDescriptors: '[]',
      };

      const extension = extensions.install({ id: input.sessionId, tools, coordinator }, projection);
      const native = await transaction.createConversation({ ownership: { kind: 'ownerless' } });

      Object.assign(state, {
        id: input.sessionId,
        publicSessionId,
        threadId: input.threadId,
        runtimeMechId: input.runtimeMechId,
        environmentId: input.environmentId,
        conversation: native.id,
        model: input.model,
        ...pinnedModelSettings({ value: input.agent['model'], expectedId: input.model }),
        instructions,
        tools,
        coordinator,
        mcpServers: projection.mcpServers,
      });

      if (input.hasBudget === false) {
        state.isUnbudgeted = true;
      }

      await configure(transaction, native.id, {
        model: { provider: 'mechane', modelId: input.model },
        instructions,
        extensions: [extension],
        maxTurns: null,
      });

      if (events.length > 0) {
        await acceptInputs(
          transaction,
          { sessionId: input.sessionId, threadId: input.threadId, isBudgetReached },
          events,
        );
      } else if (input.isArchived === true) {
        state.isArchived = true;
        state.status = 'terminated';

        await archiveManagedSessionThreads(transaction, input.sessionId);
      } else {
        await transition(transaction, {
          sessionId: input.sessionId,
          status: 'idle',
          reason: { type: 'end_turn' },
          isForced: true,
        });
      }
    }, context);

    if (input.isArchived !== true) {
      options.wake();
    }

    return await view.read(input);
  }

  async function readBudgetScope(sessionId: string): Promise<boolean> {
    if (unbudgetedSessions.has(sessionId)) {
      return false;
    }

    await flushUsage();

    const { budget, reached } = await options.withControl((store) =>
      store.getManagedSessionUsage({ workspaceId: options.scope.workspaceId, sessionId }),
    );

    if (budget === null) {
      unbudgetedSessions.add(sessionId);
    }

    return reached;
  }

  async function admitMessages(input: ManagedSessionSend | ManagedExoWake) {
    const { events: rawEvents, ...admission } = input;
    const events = preflightManagedEvents(rawEvents);
    const target = { ...options.scope, sessionId: input.sessionId };

    async function fenced<Result>(commit: () => Promise<Result>): Promise<Result> {
      if ('exoWake' in input) {
        try {
          return await options.withControl((store) =>
            store.managed.exoWakes.withAdmission({ ...target, ...input.exoWake }, commit),
          );
        } catch (error) {
          if (error instanceof KeyUnrecognized) {
            failManagedRequest(HttpStatusCode.Unauthorized, 'The exo wake credential is unavailable');
          }

          throw error;
        }
      }

      const { routine } = input;

      if (routine === undefined) {
        return await commit();
      }

      return await options.withControl((store) =>
        store.managed.routines.schedule.withAdmission({ ...target, ...routine }, commit),
      );
    }

    async function tryAdmission() {
      const attempt = await fenced(() =>
        harness.commit(async (transaction) => {
          const state = await sessionState(transaction, input.sessionId);

          if (state.isUnbudgeted === true || unbudgetedSessions.has(state.publicSessionId)) {
            if (state.isUnbudgeted !== true) {
              state.isUnbudgeted = true;
            }

            return {
              kind: 'admitted' as const,
              admitted: await acceptInputs(transaction, { ...admission, isBudgetReached: false }, events),
            };
          }

          return { kind: 'check-budget' as const, publicId: state.publicSessionId, revision: state.budgetRevision };
        }, context),
      );

      if (attempt.kind === 'admitted') {
        return attempt.admitted;
      }

      const reached = await readBudgetScope(attempt.publicId);

      return await fenced(() =>
        harness.commit(async (transaction) => {
          const state = await sessionState(transaction, input.sessionId);

          if (state.budgetRevision !== attempt.revision) {
            return null;
          }

          if (unbudgetedSessions.has(attempt.publicId)) {
            state.isUnbudgeted = true;
          }

          return await acceptInputs(transaction, { ...admission, isBudgetReached: reached }, events);
        }, context),
      );
    }

    for (let admitted = await tryAdmission(); ; admitted = await tryAdmission()) {
      if (admitted !== null) {
        options.wake();

        return admitted;
      }
    }
  }

  async function archiveThread(input: ManagedSessionThreadReference) {
    await harness.commit((transaction) => archiveManagedThread(transaction, input), context);

    options.wake();

    return await view.thread(input);
  }

  async function mutateSession(input: ManagedSessionMutation): Promise<ManagedWireObject> {
    try {
      return await lifecycle.mutateSession(input);
    } finally {
      options.wake();
    }
  }

  async function pollDelegations() {
    if (options.delegate === undefined) {
      return null;
    }

    return await advanceDelegations({ harness, target: options.delegate });
  }

  async function pump(): Promise<number | null> {
    return await pumps.run({
      run: async () => {
        await lifecycle.recoverManagedMutations();
        await abortRetiredFocus(harness);

        for (let step = 0; step < PUMP_MAX_STEP_COUNT; step += 1) {
          const id = await harness.commit(choose, context);

          if (id === null) {
            break;
          }

          if (
            !(await advanceManagedFocus(
              {
                harness,
                extensions,
                exclusive: identity.run,
                isDispatchHeld: dispatch.isDispatchHeld,
                readBudgetScope: (sessionId) => readBudgetScope(sessionId),
              },
              id,
            ))
          ) {
            break;
          }
        }

        lifetime.resume();
        await view.project();

        const delegationWake = await pollDelegations();

        const workerWake = await reconcileWorkerDemand({
          harness,
          wakeInstalledSession: options.wakeInstalledSession,
          workspaceId: options.scope.workspaceId,
          withControl: options.withControl,
        });

        return await managedWakeDeadline(harness, [delegationWake, workerWake]);
      },
    });
  }

  return {
    harness,
    options,
    open,
    send: admitMessages,
    exoWake: admitMessages,
    claimWakeCommand: (input: Parameters<typeof claimWakeCommand>[1]) =>
      identity.run(undefined, async (signal) => {
        await identity.currentEpoch();

        const claim = await options.withControl((store) =>
          store.managed.worker.withWorkerDispatch({ ...options.scope, ...input }, () =>
            harness.commit((transaction) => {
              signal.throwIfAborted();

              return claimWakeCommand(transaction, input);
            }, context),
          ),
        );

        if (claim === null) {
          failManagedRequest(HttpStatusCode.Forbidden, 'The worker lease cannot claim this command');
        }

        return claim;
      }),
    readBudgetScope,
    archiveThread,
    mutateSession,
    read: view.read,
    thread: view.thread,
    threads: view.threads,
    changes: view.changes,
    events: view.events,
    tail: view.tail,
    pump,
    canPark: lifetime.canPark,
    close: lifetime.close,
  };
}

export type ManagedAgentEngine = Awaited<ReturnType<typeof startManagedSessionEngine>>;
