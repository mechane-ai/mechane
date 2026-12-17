import type { SlotNamespace } from '@mechane/agent-slot';
import type { ControlStore } from '@mechane/control-store';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { finishRecovery } from '../control/finish-recovery.ts';
import { reportSessionDeliveryFailure } from '../http/failure.ts';
import { readInstalledDemand } from '../managed/installed-demand.ts';
import { awaitInstalledProgress, SANDBOX_PROGRESS_WINDOW_MS } from './await-installed-progress.ts';
import { resolveSandboxBackend } from './provider-dispatch.ts';
import { resumeInstalledStartup } from './reconcile-installed.ts';

type DispatchInput = {
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly sessions: Pick<SlotNamespace, 'getByName'>;
  readonly maxRows: number;
};

export async function dispatchInstalledWork(input: DispatchInput): Promise<void> {
  const { store, configuration, sessions, maxRows } = input;
  const maximumMachines = configuration.maxMachines;

  if (resolveSandboxBackend(configuration).kind === 'none') {
    return;
  }

  const provider = configuration.sandbox.provider;
  const pending = await store.managed.installed.pending({ maxRows, maximumMachines, provider });

  if (pending.length === 0) {
    return;
  }

  // Probe Pi outside the capacity transaction. An unavailable reader cannot authorize a startup.
  const observations = await Promise.all(
    pending.map(async (candidate) => {
      try {
        const demand = await readInstalledDemand({ sessions, ...candidate });

        return { ...candidate, demand };
      } catch (failure) {
        reportSessionDeliveryFailure({ operation: 'dispatch', ...candidate, failure });

        return { ...candidate, demand: 'unknown' as const };
      }
    }),
  );

  const starts = await store.managed.worker.claimInstalledWork({
    observations,
    maximumMachines,
    startupWindowMs: SANDBOX_PROGRESS_WINDOW_MS,
    origin: configuration.toolOrigin,
    signingKey: configuration.sandbox.bearer,
    provider,
  });

  await finishRecovery(
    starts.map((target) => ({
      step: target.sessionId,
      work: awaitInstalledProgress(() => resumeInstalledStartup(input, target)),
    })),
  );
}
