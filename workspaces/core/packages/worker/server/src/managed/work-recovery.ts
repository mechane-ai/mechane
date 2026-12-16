import type { SlotNamespace } from '@mechane/agent-slot';
import type { ControlStore } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import { createManagedAgentRuntime } from '@mechane/runtime';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import { ManagedHttpError } from './http-error.ts';
import { replayInstalledToolResults } from './installed-tool-receipts.ts';

type EnvironmentLosses = { readonly environmentId: string; readonly workspaceId: string; readonly sessionId?: string };

type WorkRecovery = (EnvironmentLosses | { readonly installedOnly: true }) & {
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly sessions: Pick<SlotNamespace, 'getByName'>;
};

const RECOVERY_BATCH_ROWS = 4;

export async function reconcileLostWork({ store, sessions, configuration, ...scope }: WorkRecovery): Promise<void> {
  const lossStore = store.managed.worker.losses;
  const pending = await lossStore.pending({ ...scope, maxRows: RECOVERY_BATCH_ROWS });

  const results = await Promise.allSettled(
    pending.map(async (loss) => {
      const actor = createManagedAgentRuntime(sessions, { workspaceId: loss.workspaceId, agentId: loss.agentId });

      if (loss.isInstalled) {
        const { generation, provider } = loss;

        if (generation === null || provider !== configuration.sandbox.provider) {
          throw new ManagedHttpError(HttpStatusCode.Unavailable, 'Cannot verify the released worker allocation');
        }

        if (hasInstalledWorkspaceService({ provider })) {
          await replayInstalledToolResults({ ...loss, generation, configuration, send: actor.send });
        }
      }

      await actor.loseWorkerLease({ sessionId: loss.sessionId, leaseId: loss.leaseId });
      await lossStore.clear(loss);
    }),
  );

  for (const result of results) {
    if (result.status === 'rejected') {
      throw result.reason;
    }
  }
}
