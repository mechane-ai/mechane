import { InboxDoc, LiveDoc } from '@earendil-works/pi-durable';
import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest, transientRejection } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { refusedForBudget } from './budget-resume.ts';
import { ActiveChildren } from './delegation/records.ts';
import { indexedEvents } from './event-log/collections.ts';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { appendManagedEvent, managedStableEventId } from './event-log/write.ts';
import type { AdmissionSession } from './input-turns.ts';
import { outcomeRecords } from './outcomes.ts';
import { ActiveNativeSessions, CallReceipts, inputKey, Slot, ThreadInputs } from './scheduler.ts';
import { liveThreadIds } from './thread-records.ts';
import { readManagedSessionState } from './thread-state.ts';

// Admission holds the actor transaction. Refuse long turns if we cannot check every tool receipt within this bound.
const REVIEW_EVENT_MAX_COUNT = 256;

type FailedInput = { readonly transaction: Tx; readonly state: AdmissionSession; readonly failedInputId: string };

type PrepareFailedInputResumeInput = FailedInput & {
  readonly inputs: ReadonlyArray<ManagedInputEvent>;
  readonly isBudgetReached: boolean;
};

type AssertResolvedCallInput = { readonly transaction: Tx; readonly sessionId: string; readonly toolUseId: string };

function conflict(): never {
  return failManagedRequest(HttpStatusCode.Conflict, 'The input is not the latest eligible failed turn');
}

function resumeKey(failedInputId: string) {
  return JSON.stringify(['resume-failed-input', failedInputId]);
}

async function assertIdle({ transaction, state }: FailedInput) {
  const { id } = state;

  if (state.publicSessionId !== id || state.status !== 'idle' || state.isArchived || state.isBudgetReached) {
    conflict();
  }

  if (state.waiting !== null || state.interrupt !== null || state.activeEvent !== null || state.submission !== null) {
    conflict();
  }

  if (
    state.retiringConversation !== null ||
    state.isReady ||
    state.pendingHead !== state.pendingTail ||
    state.pendingHead === 0
  ) {
    conflict();
  }

  const activity = await readManagedSessionState(transaction, id);
  const slot = await transaction.doc(Slot);
  const outcome = await outcomeRecords(id).lastInTransaction(transaction);

  if (activity.status !== 'idle' || activity.stop_reason?.['type'] !== 'retries_exhausted') {
    conflict();
  }

  if (slot.owner !== null || slot.head !== null || slot.tail !== null || outcome?.completed_at === null) {
    conflict();
  }

  if (
    (await ActiveChildren.countInTransaction(transaction)) !== 0 ||
    (await ActiveNativeSessions.countInTransaction(transaction)) !== 0 ||
    (await liveThreadIds(id).countInTransaction(transaction)) !== 1
  ) {
    conflict();
  }
}

export async function resumableModelInput({
  transaction,
  state,
}: Pick<FailedInput, 'transaction' | 'state'>): Promise<string | null> {
  const { conversation } = state;

  if (conversation === null) {
    return null;
  }

  const live = await transaction.doc(LiveDoc, conversation);
  const failure = live.runFailure;

  if (failure?.reason !== 'model_error' || failure.inputs.length !== 1) {
    return null;
  }

  if (!transientRejection(failure.detail) && failure.detail !== 'model_delivery_unconfirmed') {
    return null;
  }

  const inbox = await transaction.doc(InboxDoc, conversation);

  if (inbox.items.length !== 0 || live.run !== undefined || live.generation !== undefined) {
    return null;
  }

  if (live.tools !== undefined || live.nestedTools !== undefined || live.compactions !== undefined) {
    return null;
  }

  const submission = failure.inputs[0];

  if (submission === undefined || (await refusedForBudget(transaction, live, submission))) {
    return null;
  }

  const original = await transaction.submission(submission);

  if (original?.type !== 'input' || original.status !== 'unanswered' || original.reason !== 'model_error') {
    return null;
  }

  if (original.conversationId !== conversation) {
    return null;
  }

  return original.requestId ?? null;
}

async function assertLastInput({ transaction, state, failedInputId }: FailedInput) {
  const { id, pendingHead } = state;
  const last = await transaction.doc(ThreadInputs, inputKey(id, pendingHead - 1), null);

  if (last.eventId !== failedInputId) {
    conflict();
  }

  // A resume is always queued immediately after its failed input. A second failure cannot start a chain.
  if (pendingHead > 1) {
    const previous = await transaction.doc(ThreadInputs, inputKey(id, pendingHead - 2), null);

    if ((await managedStableEventId(id, null, resumeKey(previous.eventId))) === failedInputId) {
      conflict();
    }
  }

  if ((await indexedEvents(id, null, 'pending').countInTransaction(transaction)) !== 0) {
    conflict();
  }
}

async function assertTurnHistory({ transaction, state, failedInputId }: FailedInput) {
  const { id } = state;
  const events = sessionEvents(id);
  const processed = indexedEvents(id, null, 'processed');
  const total = await processed.totalInTransaction(transaction);

  for (let offset = 1; offset <= Math.min(total, REVIEW_EVENT_MAX_COUNT); offset += 1) {
    const eventId = await processed.readAt(transaction, total - offset);

    if (eventId === undefined) {
      conflict();
    }

    const row = await events.describe(transaction, eventId);

    if (row?.threadId !== null || row.event.processed_at === null) {
      conflict();
    }

    const { event } = row;

    if (event.type === 'user.message' && event.id === failedInputId) {
      return;
    }

    switch (event.type) {
      case 'user.message':
      case 'system.message':
      case 'user.interrupt':
      case 'user.define_outcome':
        conflict();
      case 'agent.tool_use':
      case 'agent.custom_tool_use':
      case 'agent.mcp_tool_use':
        await assertResolvedCall({ transaction, sessionId: id, toolUseId: event.id });
        break;
      default:
        break;
    }
  }

  conflict();
}

async function assertResolvedCall({ transaction, sessionId, toolUseId }: AssertResolvedCallInput) {
  const call = await transaction.doc(CallReceipts, JSON.stringify([sessionId, toolUseId]), null);

  if (call.eventId !== toolUseId || call.stage !== 'complete' || call.resultId === '') {
    conflict();
  }

  const result = await sessionEvents(sessionId).describe(transaction, call.resultId);

  if (result?.threadId !== null || result.event.processed_at === null) {
    conflict();
  }

  if (call.nativeKind === 'mcp') {
    if (result.event.type !== 'agent.mcp_tool_result' || result.event['is_error'] === true) {
      conflict();
    }
  } else if (call.resultLeaseId === undefined) {
    // A direct reply records null. Worker loss leaves the field absent even after a synthetic result closes the call.
    conflict();
  }
}

export async function prepareFailedInputResume({ inputs, isBudgetReached, ...failure }: PrepareFailedInputResumeInput) {
  const { transaction, state, failedInputId } = failure;
  const sessionId = state.id;
  const event = inputs[0];

  if (inputs.length !== 1 || event?.type !== 'user.message') {
    return failManagedRequest(HttpStatusCode.BadRequest, 'A failed input requires one new user message');
  }

  const stableKey = resumeKey(failedInputId);
  const eventId = await managedStableEventId(sessionId, null, stableKey);
  const existing = await sessionEvents(sessionId).describe(transaction, eventId);

  if (existing !== undefined) {
    const scope = { sessionId, stableKey, conflictStatus: HttpStatusCode.Conflict };

    return { events: [await appendManagedEvent(transaction, scope, event)] };
  }

  if (isBudgetReached) {
    conflict();
  }

  await assertIdle(failure);

  if ((await resumableModelInput(failure)) !== failedInputId) {
    conflict();
  }

  await assertLastInput(failure);
  await assertTurnHistory(failure);

  return { stableKey };
}
