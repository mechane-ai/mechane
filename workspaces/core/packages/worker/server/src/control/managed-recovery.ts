import type { SlotNamespace } from '@mechane/agent-slot';
import { openControlStore } from '@mechane/control-store';
import type { ControlStore, InstalledSession } from '@mechane/control-store';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { Redacted } from 'effect';
import { reportSessionDeliveryFailure } from '../http/failure.ts';
import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { ManagedRequest } from '../managed/types.ts';
import { reconcileLostWork } from '../managed/work-recovery.ts';
import { dispatchInstalledWork } from '../sandboxes/dispatch-installed.ts';
import { reconcileInstalledAllocations, waitForInstalledSession } from '../sandboxes/reconcile-installed.ts';
import { finishRecovery } from './finish-recovery.ts';

type OpenStoreInput = { readonly configuration: RuntimeConfiguration };
type DispatchContext = OpenStoreInput & { readonly sessions: Pick<SlotNamespace, 'getByName'> };
type WakeInput = DispatchContext & { readonly execution: Pick<ExecutionContext, 'waitUntil'> };
type ReconcileInput = DispatchContext & { readonly store: ControlStore };
const SWEEP_CONCURRENCY = 4;

export async function openServerStore({ configuration }: OpenStoreInput) {
  return await openControlStore({
    databaseUrl: Redacted.value(configuration.databaseUrl),
    keyring: Redacted.value(configuration.credentialKeyring),
    maxConnections: configuration.maxConnections,
  });
}

async function runWithServerStore(
  configuration: RuntimeConfiguration,
  run: (store: ControlStore) => Promise<void>,
): Promise<void> {
  const store = await openServerStore({ configuration });

  try {
    await run(store);
  } finally {
    await store.close();
  }
}

type SessionDelivery = {
  readonly execution: WakeInput['execution'];
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly operation: 'open' | 'dispatch';
  readonly work: Promise<void>;
};

function scheduleDelivery({ execution, work, ...target }: SessionDelivery): void {
  function reportFailure(failure: unknown): void {
    reportSessionDeliveryFailure({ ...target, failure });
  }

  const observed = work.catch(reportFailure);

  try {
    execution.waitUntil(observed);
  } catch (failure) {
    reportFailure(failure);
  }
}

export function installedSessionWake({ configuration, sessions, execution }: WakeInput) {
  return (session: InstalledSession): void => {
    const work = runWithServerStore(configuration, async (store) => {
      const isInstalled = await store.managed.worker.environments.isInstalled(session);

      if (!isInstalled) {
        return;
      }

      const context = { store, configuration, sessions };

      await finishRecovery([
        { step: 'session-allocation', work: recoverSession(context, session) },
        { step: 'pending-work', work: dispatchPending(context) },
      ]);
    });

    scheduleDelivery({
      execution,
      workspaceId: session.workspaceId,
      sessionId: session.sessionId,
      operation: 'dispatch',
      work,
    });
  };
}

export function installedCapacityWake({ configuration, sessions, execution }: WakeInput) {
  return (): void => {
    execution.waitUntil(
      runWithServerStore(configuration, (store) => dispatchPending({ store, configuration, sessions })),
    );
  };
}

export function sessionOpenScheduler(input: WakeInput): ManagedRequest['scheduleSessionOpen'] {
  const { configuration, sessions, execution } = input;

  return ({ scope, id }) => {
    const work = runWithServerStore(configuration, async (store) => {
      await getSessionRuntime({ store, scope, sessions }, id);
    });

    scheduleDelivery({ execution, workspaceId: scope.workspaceId, sessionId: id, operation: 'open', work });
  };
}

async function dispatchPending(input: ReconcileInput): Promise<void> {
  await dispatchInstalledWork({ ...input, maxRows: SWEEP_CONCURRENCY });
}

async function recoverSession(input: ReconcileInput, session: InstalledSession): Promise<void> {
  const target = { ...input, ...session };
  const hasReleasedCapacity = await waitForInstalledSession(target);

  if (hasReleasedCapacity) {
    await finishRecovery([
      { step: 'session-loss', work: reconcileLostWork(target) },
      { step: 'released-capacity', work: dispatchPending(input) },
    ]);

    return;
  }

  await reconcileLostWork(target);
}

export async function recoverInstalledSessions(input: ReconcileInput): Promise<void> {
  await finishRecovery([
    {
      step: 'allocated-machines',
      work: reconcileInstalledAllocations({
        ...input,
        maxRows: SWEEP_CONCURRENCY,
        dispatchPending: () => dispatchPending(input),
      }),
    },
    { step: 'lost-work', work: reconcileLostWork({ ...input, installedOnly: true }) },
    { step: 'pending-work', work: dispatchPending(input) },
  ]);
}
