import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { hasDedicatedBash, INSTALLED_WAKE_COMMAND } from '@mechane/sandbox-wire';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { appendManagedEvent } from './event-log/write.ts';
import type { AdmissionSession } from './input-turns.ts';
import { transition } from './lifecycle.ts';
import type { ManagedWakeClaim, ManagedWakeCommand } from './protocol.ts';
import { replayToolReply } from './result-replay.ts';
import type { ResultSource } from './result-replay.ts';
import { ActiveNativeSessions, CallReceipts, sessionState } from './scheduler.ts';
import { finishManagedTurn } from './turn-settlement.ts';
import { assertWorkerCallExposure } from './worker-exposure.ts';

function requireDedicatedBash(state: AdmissionSession): void {
  if (!hasDedicatedBash(JSON.parse(state.tools))) {
    failManagedRequest(
      HttpStatusCode.Forbidden,
      'Direct wakes require a dedicated session with only pre-approved Bash',
    );
  }
}

type WakeAdmission = {
  readonly state: AdmissionSession;
  readonly stableKey: string;
  readonly command: ManagedWakeCommand;
  readonly isBudgetReached: boolean;
};

export async function admitWakeCommand(transaction: Tx, { state, stableKey, command, isBudgetReached }: WakeAdmission) {
  const sessionId = state.id;

  if (
    state.isArchived ||
    state.status !== 'idle' ||
    state.publicSessionId !== sessionId ||
    state.waiting !== null ||
    state.activeEvent !== null ||
    isBudgetReached ||
    state.isBudgetReached
  ) {
    failManagedRequest(HttpStatusCode.Forbidden, 'The session cannot accept an installed wake');
  }

  requireDedicatedBash(state);
  await transition(transaction, { sessionId, status: 'running' });

  // Publish one worker request, never a Pi conversation input. Only the installed lease can claim its reference.
  const event = await appendManagedEvent(
    transaction,
    { sessionId, stableKey },
    {
      type: 'agent.tool_use',
      name: 'bash',
      input: { command: INSTALLED_WAKE_COMMAND },
      evaluated_permission: 'allow',
      evaluation: { type: 'always_allow' },
    },
  );
  const receipt = await transaction.doc(CallReceipts, JSON.stringify([sessionId, event.id]), null);
  receipt.eventId = event.id;
  receipt.nativeKind = 'worker';
  receipt.nativeId = command.occurrenceId;
  receipt.wakeCommand = command;
  const session = await sessionState(transaction, sessionId);
  session.waiting = event.id;
  session.activeEvent = event.id;
  await ActiveNativeSessions.put(transaction, sessionId, sessionId);

  return event;
}

export async function claimWakeCommand(transaction: Tx, claim: ManagedWakeClaim): Promise<ManagedWakeCommand> {
  const { sessionId, toolUseId } = claim;
  const state = await sessionState(transaction, sessionId);
  const call = await transaction.doc(CallReceipts, JSON.stringify([sessionId, toolUseId]), null);

  if (
    state.waiting !== toolUseId ||
    state.interrupt !== null ||
    state.isArchived ||
    state.mutationId !== null ||
    state.status !== 'running' ||
    state.isBudgetReached ||
    call.wakeCommand === undefined ||
    call.hasStartedDispatch === true ||
    call.stage !== 'result'
  ) {
    return failManagedRequest(HttpStatusCode.Forbidden, 'No pending wake is available to this worker');
  }

  await assertWorkerCallExposure(transaction, claim, toolUseId);
  requireDedicatedBash(state);
  call.hasStartedDispatch = true;

  return { ...call.wakeCommand };
}

type WakeResult = {
  readonly state: AdmissionSession;
  readonly event: Extract<ManagedInputEvent, { readonly type: 'user.tool_result' }>;
  readonly source: ResultSource;
  readonly isBudgetReached: boolean;
};

export async function settleWakeCommand(transaction: Tx, { state, event, source, isBudgetReached }: WakeResult) {
  const sessionId = state.id;
  const id = event.tool_use_id;
  const receipt = await transaction.doc(CallReceipts, JSON.stringify([sessionId, id]), null);

  if (receipt.wakeCommand === undefined) {
    return null;
  }

  if (source.workerLeaseId === undefined && !source.isWorkerRecovery) {
    return failManagedRequest(HttpStatusCode.Forbidden, 'Only the installed worker can return a wake result');
  }

  if (receipt.stage === 'complete') {
    const { resultId, resultLeaseId } = receipt;
    const { workerLeaseId } = source;

    return await replayToolReply({ transaction, sessionId, resultId, resultLeaseId, workerLeaseId, submitted: event });
  }

  if (state.waiting !== id || receipt.stage !== 'result') {
    return failManagedRequest(HttpStatusCode.BadRequest, 'This wake command is no longer pending');
  }

  if (receipt.hasStartedDispatch !== true && event.is_error !== true) {
    return failManagedRequest(HttpStatusCode.Forbidden, 'A worker cannot report success for an unclaimed wake');
  }

  const result = await appendManagedEvent(transaction, { sessionId }, event);
  receipt.resultId = result.id;
  receipt.stage = 'complete';

  if (source.workerLeaseId !== undefined) {
    receipt.resultLeaseId = source.workerLeaseId;
  }

  const session = await sessionState(transaction, sessionId);
  session.isBudgetReached = isBudgetReached;

  if (state.interrupt !== null) {
    await finishManagedTurn(transaction, sessionId, { kind: 'interrupted' });
  } else {
    await finishManagedTurn(transaction, sessionId);
  }

  return result;
}
