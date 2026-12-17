import type { SlotNamespace } from '@mechane/agent-slot';
import type { ControlStore, InstalledSession } from '@mechane/control-store';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { readManagedProviderScope, startManagedSandboxWorker, touchManagedSandboxWorker } from '@mechane/runtime';
import type { SandboxProviderAdapter } from '@mechane/sandbox-provider';
import { deriveRuntimeImage } from '@mechane/sandbox-wire';
import { Duration, Option } from 'effect';
import { reportSessionDeliveryFailure } from '../http/failure.ts';
import { readInstalledDemand } from '../managed/installed-demand.ts';
import { awaitInstalledProgress, SANDBOX_PROGRESS_WINDOW_MS } from './await-installed-progress.ts';
import { resolveSandboxBackend } from './provider-dispatch.ts';
import { adapterScope, releaseInstalledAllocation } from './release-installed.ts';

type ReconcileContext = { readonly store: ControlStore; readonly configuration: RuntimeConfiguration };

type SessionReader = Pick<SlotNamespace, 'getByName'>;
type StartupContext = ReconcileContext & { readonly sessions: SessionReader };

type AllocationStore = ControlStore['managed']['worker']['allocations'];
type AllocationCheck = Awaited<ReturnType<AllocationStore['due']>>[number];

async function reconcileAllocation(
  context: ReconcileContext,
  allocation: AllocationCheck,
  sessions: SessionReader | null,
): Promise<boolean> {
  if (allocation.action === 'release') {
    return await releaseInstalledAllocation(context, allocation);
  }

  if (allocation.provider !== context.configuration.sandbox.provider) {
    return false;
  }

  if (allocation.action === 'start') {
    if (allocation.provider === 'cloudflare') {
      return await awaitInstalledProgress(() => resumeInstalledStartup({ ...context, sessions }, allocation));
    }

    return await resumeInstalledStartup({ ...context, sessions }, allocation);
  }

  if (allocation.provider !== 'cloudflare') {
    return false;
  }

  return await releaseLostInstalledAllocation(context, allocation);
}

type StartupScope = InstalledSession & { readonly generation: number };

async function releaseLostInstalledAllocation(
  { store, configuration }: ReconcileContext,
  allocation: StartupScope & { readonly providerScope: string | null },
): Promise<boolean> {
  const providerScope = allocation.providerScope ?? (await readManagedProviderScope(configuration));
  const isLost = await touchManagedSandboxWorker({ ...allocation, providerScope, sandbox: configuration.sandbox });

  if (!isLost) {
    return false;
  }

  return await expireLostInstalledAllocation({ store, configuration }, allocation);
}

async function expireLostInstalledAllocation(
  { store, configuration }: ReconcileContext,
  allocation: StartupScope,
): Promise<boolean> {
  await store.managed.worker.allocations.expireLost(allocation);

  return await reconcileInstalledRelease({ store, configuration, ...allocation });
}

export async function resumeInstalledStartup(
  { store, configuration, sessions }: ReconcileContext & { readonly sessions: SessionReader | null },
  scope: StartupScope & { readonly agentId: string | null },
): Promise<boolean> {
  const { agentId, workspaceId, sessionId } = scope;

  if (sessions === null || agentId === null) {
    return false;
  }

  const demand = await readInstalledDemand({ sessions, workspaceId, sessionId, agentId });

  if (demand !== 'waiting') {
    return false;
  }

  return await startInstalledWorker({ store, configuration }, scope);
}

async function launchScope(configuration: RuntimeConfiguration): Promise<string> {
  if (configuration.sandbox.provider === 'cloudflare') {
    return await readManagedProviderScope(configuration);
  }

  return adapterScope(configuration);
}

async function startInstalledWorker({ store, configuration }: ReconcileContext, scope: StartupScope): Promise<boolean> {
  const backend = resolveSandboxBackend(configuration);

  if (backend.kind === 'none') {
    return false;
  }

  const { sandbox, toolOrigin: apiOrigin } = configuration;
  const providerScope = await launchScope(configuration);

  const grant = await store.managed.worker.allocations.resumeStartup({
    ...scope,
    origin: apiOrigin,
    signingKey: configuration.sandbox.bearer,
  });

  if (grant === null) {
    return false;
  }

  const launch = { ...scope, provider: sandbox.provider, providerScope };

  if (!(await store.managed.worker.allocations.bindLaunch(launch))) {
    return false;
  }

  if (backend.kind === 'adapter') {
    await launchAdapter({ store, configuration }, scope, grant, backend.adapter);

    return false;
  }

  const startRequest: Parameters<typeof startManagedSandboxWorker>[0] = {
    ...scope,
    workId: grant.workId,
    workSecret: grant.workSecret,
    apiOrigin,
    sandbox,
    providerScope,
    ...(configuration.sandbox.workerIdleMs !== null && {
      maxIdle: Duration.millis(configuration.sandbox.workerIdleMs),
    }),
    ...(grant.runtimeSpec !== null && { runtime: grant.runtimeSpec }),
  };

  const isLost = await startManagedSandboxWorker(startRequest);

  return isLost && (await expireLostInstalledAllocation({ store, configuration }, scope));
}

type StartupGrant = NonNullable<Awaited<ReturnType<AllocationStore['resumeStartup']>>>;

async function launchAdapter(
  { store, configuration }: ReconcileContext,
  scope: StartupScope,
  grant: StartupGrant,
  adapter: SandboxProviderAdapter,
): Promise<void> {
  const { workspaceId, environmentId, sessionId, generation } = scope;
  const apiOrigin = configuration.toolOrigin;
  const derivedImage = deriveRuntimeImage({
    installationImage: Option.some(configuration.sandbox.image),
    runtime: Option.fromNullishOr(grant.runtimeSpec),
  });
  const image = Option.getOrElse(derivedImage, () => configuration.sandbox.image);

  const handle = await adapter.startOrResume({
    workspaceId,
    environmentId,
    sessionId,
    generation,
    workId: grant.workId,
    workSecret: grant.workSecret,
    apiOrigin,
    image,
    existingSandboxId: null,
    snapshotId: grant.snapshotId,
  });

  await store.managed.worker.allocations.recordProviderHandle({
    workspaceId,
    environmentId,
    sessionId,
    generation,
    provider: adapter.kind,
    sandboxId: handle.sandboxId,
  });
}

export async function destroyExternalSandboxSession({
  store,
  configuration,
  workspaceId,
  environmentId,
  sessionId,
}: ReconcileContext & InstalledSession): Promise<void> {
  const backend = resolveSandboxBackend(configuration);

  if (backend.kind !== 'adapter') {
    return;
  }

  const allocation = await store.managed.worker.allocations.status({ workspaceId, environmentId, sessionId });

  if (
    allocation !== null &&
    (allocation.provider !== backend.adapter.kind || allocation.providerScope !== adapterScope(configuration))
  ) {
    throw new Error('The sandbox owner cannot be verified for deletion');
  }

  if (allocation?.providerSandboxId !== null && allocation?.providerSandboxId !== undefined) {
    await backend.adapter.destroy({ sandboxId: allocation.providerSandboxId });
  }
}

type ReconcileInput = StartupContext & { readonly maxRows: number; readonly dispatchPending: () => Promise<void> };

type ReleaseInput = ReconcileContext & StartupScope;

export async function reconcileInstalledRelease({ store, configuration, ...release }: ReleaseInput): Promise<boolean> {
  const allocations = store.managed.worker.allocations;
  const [pending] = await allocations.due({ maxRows: 1, release });

  if (pending !== undefined) {
    return await reconcileAllocation({ store, configuration }, pending, null);
  }

  const current = await allocations.status(release);

  return current?.state === 'released' && release.generation === current.generation;
}

export async function waitForInstalledSession(input: StartupContext & InstalledSession): Promise<boolean> {
  const allocations = input.store.managed.worker.allocations;
  const current = await allocations.status(input);

  if (current === null || current.state === 'released') {
    return false;
  }

  const { workspaceId, environmentId, sessionId } = input;
  const target = { workspaceId, environmentId, sessionId, generation: current.generation };

  if (
    current.state !== 'active' ||
    current.provider !== 'cloudflare' ||
    input.configuration.sandbox.provider !== current.provider
  ) {
    return await reconcileInstalledRelease({ ...input, ...target });
  }

  const [pending] = await allocations.due({ maxRows: 1, wake: target, startupWindowMs: SANDBOX_PROGRESS_WINDOW_MS });

  if (pending !== undefined) {
    return await reconcileAllocation(input, pending, input.sessions);
  }

  return await awaitInstalledProgress(async () => {
    if (await releaseLostInstalledAllocation(input, { ...target, providerScope: current.providerScope })) {
      return true;
    }

    return await reconcileInstalledRelease({ ...input, ...target });
  });
}

export async function reconcileInstalledAllocations({
  store,
  configuration,
  maxRows,
  sessions,
  dispatchPending,
}: ReconcileInput): Promise<void> {
  const due = await store.managed.worker.allocations.due({ maxRows, startupWindowMs: SANDBOX_PROGRESS_WINDOW_MS });

  const results = await Promise.allSettled(
    due.map(async (allocation) => {
      try {
        return await reconcileAllocation({ store, configuration }, allocation, sessions);
      } catch (failure) {
        const { workspaceId, sessionId } = allocation;
        reportSessionDeliveryFailure({ operation: 'reconcile', workspaceId, sessionId, failure });
        throw failure;
      }
    }),
  );

  if (results.some((result) => result.status === 'fulfilled' && result.value)) {
    await dispatchPending();
  }

  for (const result of results) {
    if (result.status === 'rejected') {
      throw result.reason;
    }
  }
}
