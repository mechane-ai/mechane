import type { SlotNamespace } from '@mechane/agent-slot';
import { isInstalledEnvironment } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import { ManagedRuntimeError } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { createManagedAgentRuntime } from '@mechane/runtime';
import type { ManagedSessionSend, RuntimeConfiguration } from '@mechane/runtime';
import { capturePromise } from '@mechane/utilities';
import { Result, Schema } from 'effect';
import { deliverInstalledToolResult, recoverInstalledToolResult } from './installed-tool-receipts.ts';

type WorkRecovery = {
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly sessions: Pick<SlotNamespace, 'getByName'>;
  readonly environmentId: string;
  readonly workspaceId: string;
  readonly sessionId?: string;
};

const RECOVERY_BATCH_ROWS = 4;
const TERMINAL_RESULT_REFUSALS: ReadonlySet<number> = new Set([HttpStatusCode.BadRequest, HttpStatusCode.Forbidden]);

type ReplayInput = {
  readonly actor: ReturnType<typeof createManagedAgentRuntime>;
  readonly eventBatch: ManagedSessionSend;
};

async function replayResult({ actor, eventBatch }: ReplayInput): Promise<void> {
  const sending = actor.send(eventBatch);
  const sent = await capturePromise({ promise: sending });

  if (Result.isSuccess(sent)) {
    return;
  }

  const refusal = sent.failure;

  if (!Schema.is(ManagedRuntimeError)(refusal) || !TERMINAL_RESULT_REFUSALS.has(refusal.status)) {
    Result.getOrThrow(sent);
  }
}

export async function reconcileLostWork({ store, sessions, configuration, ...scope }: WorkRecovery): Promise<void> {
  const lossStore = store.managed.worker.losses;
  const pending = await lossStore.pending({ ...scope, maxRows: RECOVERY_BATCH_ROWS });

  await Promise.all(
    pending.map(async (loss) => {
      const actor = createManagedAgentRuntime(sessions, { workspaceId: loss.workspaceId, agentId: loss.agentId });

      if (isInstalledEnvironment(loss) && configuration.sandbox.provider === 'cloudflare') {
        const identity = { ...loss, configuration };

        for (
          let receipt = await recoverInstalledToolResult(identity);
          receipt !== null;
          receipt = await recoverInstalledToolResult(identity)
        ) {
          const eventBatch = { sessionId: loss.sessionId, workerLeaseId: loss.leaseId, events: [receipt.event] };

          await replayResult({ actor, eventBatch });
          await deliverInstalledToolResult({ ...identity, toolId: receipt.toolId });
        }
      }

      await actor.loseWorkerLease({ sessionId: loss.sessionId, leaseId: loss.leaseId });
      await lossStore.clear(loss);
    }),
  );
}
