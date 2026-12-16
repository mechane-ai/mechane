import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { matchesToolResult } from '@mechane/sandbox-wire';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { readManagedEvent } from './event-log/write.ts';
import type { ManagedEvent } from './protocol.ts';

export type ToolReply = Extract<
  ManagedInputEvent,
  { readonly type: 'user.tool_confirmation' | 'user.tool_result' | 'user.custom_tool_result' }
>;

export function replyUseId(event: ToolReply): string {
  if (event.type === 'user.custom_tool_result') {
    return event.custom_tool_use_id;
  }

  return event.tool_use_id;
}

export type ResultSource = { readonly workerLeaseId: string | undefined; readonly isWorkerRecovery: boolean };

type Replay = {
  readonly transaction: Tx;
  readonly sessionId: string;
  readonly resultId: string;
  readonly resultLeaseId: string | null | undefined;
  readonly workerLeaseId: string | undefined;
  readonly submitted: ToolReply;
};

export async function replayToolReply({
  transaction,
  sessionId,
  resultId,
  resultLeaseId,
  workerLeaseId,
  submitted,
}: Replay): Promise<ManagedEvent> {
  const accepted = await readManagedEvent(transaction, sessionId, resultId);

  if (submitted.type === 'user.tool_confirmation') {
    if (accepted?.type === submitted.type && submitted.result === accepted['result']) {
      return accepted;
    }

    return failManagedRequest(HttpStatusCode.BadRequest, 'This delegated call has already been resolved');
  }

  // Client submissions record null. Synthetic and older results have no proof of submission.
  if (
    resultLeaseId === (workerLeaseId ?? null) &&
    accepted !== undefined &&
    matchesToolResult({ submitted, accepted })
  ) {
    return accepted;
  }

  return failManagedRequest(HttpStatusCode.Conflict, 'This tool call already has a different result or source');
}
