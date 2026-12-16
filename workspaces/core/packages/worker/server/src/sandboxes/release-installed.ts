import type { ControlStore } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import { ManagedSandboxResponseError, readManagedProviderScope, releaseManagedSandboxWorker } from '@mechane/runtime';
import type { RuntimeConfiguration } from '@mechane/runtime';
import type { SandboxProviderAdapter } from '@mechane/sandbox-provider';
import { ManagedReleaseOutcome } from '@mechane/sandbox-wire';
import { createHash } from 'node:crypto';
import { resolveSandboxBackend } from './provider-dispatch.ts';

type ReleaseContext = { readonly store: ControlStore; readonly configuration: RuntimeConfiguration };
type AllocationStore = ControlStore['managed']['worker']['allocations'];
type AllocationCheck = Awaited<ReturnType<AllocationStore['due']>>[number];
type Disposition = Pick<Parameters<AllocationStore['recordRelease']>[0], 'outcome' | 'providerScope'>;

export function adapterScope({ sandbox }: RuntimeConfiguration): string {
  if (sandbox.provider === 'modal') {
    const owner = JSON.stringify([sandbox.provider, sandbox.modal.baseUrl, sandbox.modal.appName]);

    return createHash('sha256').update(owner).digest('hex');
  }

  const owner = JSON.stringify([sandbox.provider, sandbox.tensorlake.baseUrl]);

  return createHash('sha256').update(owner).digest('hex');
}

async function releaseAdapter(
  { store }: ReleaseContext,
  allocation: AllocationCheck,
  adapter: SandboxProviderAdapter,
): Promise<ManagedReleaseOutcome> {
  const sandboxId = allocation.providerSandboxId;

  if (sandboxId === null || allocation.launchRequested !== true) {
    return ManagedReleaseOutcome.Conflict;
  }

  const observed = await adapter.status({ sandboxId });

  if (observed.sandboxId !== sandboxId || observed.provider !== allocation.provider) {
    return ManagedReleaseOutcome.Conflict;
  }

  if (observed.status === 'stopped' || observed.status === 'suspended') {
    return ManagedReleaseOutcome.RecoveryRequired;
  }

  if (observed.status !== 'running') {
    return ManagedReleaseOutcome.Retryable;
  }

  const stopped = await adapter.stop({ sandboxId, shouldSnapshot: true });
  const snapshotId = stopped.snapshotId;

  if (snapshotId !== null) {
    await store.managed.worker.allocations.recordSnapshot({ ...allocation, snapshotId });
  }

  const current = await adapter.status({ sandboxId });

  if (current.sandboxId !== sandboxId || current.provider !== allocation.provider) {
    return ManagedReleaseOutcome.Conflict;
  }

  if (current.status !== 'stopped' && current.status !== 'suspended') {
    return ManagedReleaseOutcome.Retryable;
  }

  if (snapshotId === null || snapshotId.length === 0) {
    return ManagedReleaseOutcome.RecoveryRequired;
  }

  return ManagedReleaseOutcome.Completed;
}

async function settleRelease(context: ReleaseContext, allocation: AllocationCheck): Promise<Disposition> {
  const { configuration } = context;
  const { providerScope } = allocation;
  const conflict = { providerScope, outcome: ManagedReleaseOutcome.Conflict };

  if (configuration.sandbox.provider !== allocation.provider) {
    return conflict;
  }

  const backend = resolveSandboxBackend(configuration);

  if (backend.kind === 'none') {
    return conflict;
  }

  if (allocation.launchRequested === false) {
    return { providerScope, outcome: ManagedReleaseOutcome.Completed };
  }

  if (backend.kind === 'adapter') {
    if (adapterScope(configuration) !== providerScope) {
      return conflict;
    }

    const outcome = await releaseAdapter(context, allocation, backend.adapter);

    return { outcome, providerScope };
  }

  const sandbox = configuration.sandbox;
  const expected = providerScope ?? (await readManagedProviderScope({ sandbox }));
  const outcome = await releaseManagedSandboxWorker({ ...allocation, sandbox, providerScope: expected });

  if (outcome === ManagedReleaseOutcome.Conflict || outcome === ManagedReleaseOutcome.Retryable) {
    return { outcome, providerScope };
  }

  return { outcome, providerScope: expected };
}

export async function releaseInstalledAllocation(
  context: ReleaseContext,
  allocation: AllocationCheck,
): Promise<boolean> {
  const { allocations } = context.store.managed.worker;
  const disposition = await settleRelease(context, allocation).catch((failure: unknown): Disposition => {
    const { providerScope } = allocation;

    if (failure instanceof ManagedSandboxResponseError && failure.status === HttpStatusCode.Conflict) {
      return { providerScope, outcome: ManagedReleaseOutcome.Conflict };
    }

    return { providerScope, outcome: ManagedReleaseOutcome.Retryable };
  });

  return await allocations.recordRelease({ ...allocation, ...disposition });
}
