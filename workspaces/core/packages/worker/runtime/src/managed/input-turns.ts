import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { pauseManagedBudget } from './budget-resume.ts';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { appendManagedEvent, processManagedEvent, readManagedEvent } from './event-log/write.ts';
import { transition } from './lifecycle.ts';
import { recordManagedOutcomeEvidence } from './outcomes.ts';
import type { ManagedEvent } from './protocol.ts';
import { replayToolReply, replyUseId } from './result-replay.ts';
import type { ResultSource, ToolReply } from './result-replay.ts';
import { CallReceipts, enqueue, sessionState } from './scheduler.ts';
import { finishManagedTurn, interrupts } from './turn-settlement.ts';

export type AdmissionSession = Awaited<ReturnType<typeof sessionState>>;

function callKey(id: string, toolId: string) {
  return JSON.stringify([id, toolId]);
}

export async function pendingManagedCall(transaction: Tx, state: AdmissionSession): Promise<boolean> {
  if (state.waiting === null) {
    return false;
  }

  const receipt = await transaction.doc(CallReceipts, callKey(state.id, state.waiting), null);

  return receipt.stage !== 'complete' && (receipt.stage === 'approval' || receipt.nativeKind === 'custom');
}

type ReplyAdmission = {
  readonly state: AdmissionSession;
  readonly isBudgetReached: boolean;
  readonly source: ResultSource;
};

export async function acceptManagedToolReply(
  transaction: Tx,
  { state, isBudgetReached, source }: ReplyAdmission,
  event: ToolReply,
): Promise<ManagedEvent> {
  const id = replyUseId(event);
  const call = await transaction.doc(CallReceipts, callKey(state.id, id), null);

  if (call.eventId === '' || call.eventId !== id) {
    failManagedRequest(HttpStatusCode.BadRequest, 'Unknown tool call in this session');
  }

  if (event.type === 'user.custom_tool_result' && call.nativeKind !== 'custom') {
    failManagedRequest(HttpStatusCode.BadRequest, 'The result does not refer to a custom tool call');
  }

  if (event.type === 'user.tool_result' && call.nativeKind !== 'worker') {
    failManagedRequest(HttpStatusCode.BadRequest, 'This tool does not accept a worker result');
  }

  if (event.type !== 'user.tool_confirmation' && call.stage === 'complete') {
    return await replayToolReply({
      transaction,
      sessionId: state.id,
      resultId: call.resultId,
      resultLeaseId: call.resultLeaseId,
      workerLeaseId: source.workerLeaseId,
      submitted: event,
    });
  }

  if (state.waiting !== id) {
    failManagedRequest(HttpStatusCode.BadRequest, 'The tool call is no longer pending');
  }

  const isConfirmation = event.type === 'user.tool_confirmation';

  if (isConfirmation !== (call.stage === 'approval') || call.stage === 'complete') {
    failManagedRequest(HttpStatusCode.BadRequest, 'Unexpected response for this stage of the tool call');
  }

  const admitted = await appendManagedEvent(transaction, { sessionId: state.id }, event);

  if (event.type === 'user.tool_confirmation' && event.result === 'allow') {
    call.stage = 'result';

    const processedAt = await processManagedEvent(transaction, state.id, admitted.id);

    await transition(transaction, { sessionId: state.id, status: 'running' });

    if (call.nativeKind === 'mcp') {
      await enqueue(transaction, state.id);
    }

    return { ...admitted, processed_at: processedAt };
  }

  call.stage = 'complete';
  call.resultId = admitted.id;

  if (!isConfirmation && !source.isWorkerRecovery) {
    call.resultLeaseId = source.workerLeaseId ?? null;
  }

  let settled = admitted;

  if (isConfirmation) {
    const processedAt = await processManagedEvent(transaction, state.id, admitted.id);
    settled = { ...admitted, processed_at: processedAt };
  }

  if (event.type === 'user.tool_result') {
    const origin = await readManagedEvent(transaction, state.id, id);

    if (origin !== undefined) {
      await recordManagedOutcomeEvidence(transaction, state.id, { call: origin, result: settled });
    }
  }

  if (isBudgetReached && state.interrupt === null) {
    await pauseManagedBudget(transaction, state.id);
  } else {
    await transition(transaction, { sessionId: state.id, status: 'running' });
    await enqueue(transaction, state.id);
  }

  return settled;
}

export async function pendingExternalEffect(
  transaction: Tx,
  state: AdmissionSession,
): Promise<'worker' | 'mcp' | null> {
  if (state.waiting === null) {
    return null;
  }

  const call = await transaction.doc(CallReceipts, callKey(state.id, state.waiting), null);

  if (call.stage !== 'result') {
    return null;
  }

  if (call.nativeKind === 'worker' && (call.wakeCommand === undefined || call.hasStartedDispatch === true)) {
    return 'worker';
  }

  if (call.nativeKind === 'mcp' && call.hasStartedDispatch === true) {
    return 'mcp';
  }

  return null;
}

export async function interruptManagedTurn(
  transaction: Tx,
  state: AdmissionSession,
  event: Extract<ManagedInputEvent, { readonly type: 'user.interrupt' }>,
): Promise<ManagedEvent> {
  if (
    event.session_thread_id !== null &&
    event.session_thread_id !== undefined &&
    event.session_thread_id !== state.threadId
  ) {
    failManagedRequest(HttpStatusCode.NotFound, 'Thread not found');
  }

  const admitted = await appendManagedEvent(transaction, { sessionId: state.id }, event);

  if (state.activeEvent === null && state.pendingHead === state.pendingTail) {
    const processedAt = await processManagedEvent(transaction, state.id, admitted.id);

    return { ...admitted, processed_at: processedAt };
  }

  // A dispatched worker or MCP call owns its result, even if its caller requests an interrupt.
  const effect = await pendingExternalEffect(transaction, state);

  if (effect === null && state.waiting !== null) {
    const closedWake = await interruptPendingTool(transaction, state.id, state.waiting);

    if (closedWake) {
      const processedAt = await processManagedEvent(transaction, state.id, admitted.id);

      await finishManagedTurn(transaction, state.id, { kind: 'interrupted' });

      return { ...admitted, processed_at: processedAt };
    }
  }

  await interrupts(state.id).put(transaction, admitted.id, admitted.id);

  const session = await sessionState(transaction, state.id);
  session.interrupt ??= admitted.id;

  if (effect !== null) {
    return admitted;
  }

  await transition(transaction, { sessionId: state.id, status: 'running' });
  await enqueue(transaction, state.id);

  return admitted;
}

async function interruptPendingTool(transaction: Tx, sessionId: string, toolId: string): Promise<boolean> {
  const call = await transaction.doc(CallReceipts, callKey(sessionId, toolId), null);

  if (call.stage === 'complete') {
    return false;
  }

  const isWake = call.wakeCommand !== undefined;
  const text = isWake
    ? 'The wake command was interrupted before dispatch.'
    : 'Tool execution was interrupted before completion. Please retry.';
  const result = await appendManagedEvent(
    transaction,
    { sessionId, stableKey: `interrupt-call:${call.eventId}` },
    { ...interruptedResult(call.nativeKind, call.eventId), is_error: true, content: [{ type: 'text', text }] },
  );

  call.resultId = result.id;
  call.stage = 'complete';

  return isWake;
}

function interruptedResult(kind: string, id: string) {
  switch (kind) {
    case 'mcp':
      return { type: 'agent.mcp_tool_result', mcp_tool_use_id: id };
    case 'custom':
      return { type: 'user.custom_tool_result', custom_tool_use_id: id };
    default:
      return { type: 'user.tool_result', tool_use_id: id };
  }
}
