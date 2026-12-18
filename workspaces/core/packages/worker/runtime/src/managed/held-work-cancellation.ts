import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { InboxDoc, LiveDoc } from '@earendil-works/pi-durable';
import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HeldWorkCancellationChanges } from '@mechane/protocol';
import type { HeldWorkReview } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import type { ActorRecordReader } from '../actor/record-store.ts';
import type { CallInspection } from './call-diagnostic-protocol.ts';
import { ActiveChildren, Children } from './delegation/records.ts';
import { EventClock, indexedEvents } from './event-log/collections.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { managedEventSequence } from './event-log/write.ts';
import { outcomeRecords } from './outcomes.ts';
import type { ManagedSessionMutation } from './protocol.ts';
import { ActiveNativeSessions, CallReceipts, inputKey, Sessions, Slot, ThreadInputs } from './scheduler.ts';
import { liveThreadIds, requiredThread, threadRecords } from './thread-records.ts';
import { isWorkerCallReady } from './worker-demand.ts';
import { exposedWorkerCall, readWorkerExposure } from './worker-exposure.ts';

type Session = ReturnType<typeof Sessions.definition.initial>;
type Receipt = ReturnType<typeof CallReceipts.definition.initial>;
type Review = { readonly transaction: Tx; readonly state: Session };
type InspectHeldWorkInput = CallInspection & { readonly reader: ActorRecordReader };
type InspectPendingMessagesInput = { readonly reader: ActorRecordReader; readonly state: Session };
type WorkerReceiptInput = { readonly receipt: Receipt | undefined; readonly toolUseId: string };
type AssertUnexposedCallInput = Review & Pick<HeldWorkCancellationChanges, 'toolUseId' | 'leaseId'>;

function changed(): never {
  return failManagedRequest(HttpStatusCode.Conflict, 'The session no longer has a single unexposed worker wait');
}

function pendingWorker({ state, sessionId }: { readonly state: Session; readonly sessionId: string }) {
  if (state.id !== sessionId || state.publicSessionId !== sessionId || state.isArchived) {
    changed();
  }

  if (state.status !== 'running' || state.waiting === null || state.activeEvent === null) {
    changed();
  }

  if (state.isReady || state.interrupt !== null || state.isBudgetReached) {
    changed();
  }

  if (state.mutationId !== null || state.retiringConversation !== null || state.submission === null) {
    changed();
  }

  return state.waiting;
}

function workerReceipt({ receipt, toolUseId }: WorkerReceiptInput) {
  if (receipt?.nativeKind !== 'worker' || receipt.eventId !== toolUseId || !isWorkerCallReady(receipt)) {
    changed();
  }

  if (receipt.wakeCommand !== undefined || receipt.hasStartedDispatch === true) {
    changed();
  }

  if (receipt.resultId !== '' || receipt.resultLeaseId !== undefined) {
    changed();
  }

  return receipt;
}

export async function inspectHeldWork({ reader, sessionId, leaseId }: InspectHeldWorkInput): Promise<HeldWorkReview> {
  const clock = await reader.snapshot(EventClock, sessionId, BACKGROUND_CONTEXT);
  const state = await reader.snapshot(Sessions, sessionId, BACKGROUND_CONTEXT);

  if (state === undefined || clock === undefined) {
    changed();
  }

  const toolUseId = pendingWorker({ state, sessionId });
  const key = JSON.stringify([sessionId, toolUseId]);
  workerReceipt({ receipt: await reader.snapshot(CallReceipts, key, BACKGROUND_CONTEXT), toolUseId });

  if (
    (await ActiveNativeSessions.get(reader, sessionId)) !== sessionId ||
    (await threadRecords(sessionId).count(reader)) !== 1
  ) {
    changed();
  }

  if (leaseId !== null && (await readWorkerExposure({ reader, lease: { sessionId, leaseId }, toolUseId }))) {
    changed();
  }

  const latest = await indexedEvents(sessionId, null, 'processed').page(reader, { isReversed: true, maxRows: 1 });
  const pendingEventIds = await inspectPendingMessages({ reader, state });
  const current = await reader.snapshot(EventClock, sessionId, BACKGROUND_CONTEXT);

  if (latest.items[0] !== toolUseId || current?.sequence !== clock.sequence) {
    changed();
  }

  return { sequence: clock.sequence, toolUseId, pendingEventIds };
}

async function inspectPendingMessages({ reader, state }: InspectPendingMessagesInput) {
  const sessionId = state.id;
  const pendingEventIds = await indexedEvents(sessionId, null, 'pending').all(reader);

  if (state.pendingTail - state.pendingHead !== pendingEventIds.length) {
    changed();
  }

  for (const [offset, id] of pendingEventIds.entries()) {
    const queued = await reader.snapshot(
      ThreadInputs,
      inputKey(sessionId, state.pendingHead + offset),
      BACKGROUND_CONTEXT,
    );
    const message = await sessionEvents(sessionId).inspect(reader, id);

    if (queued?.eventId !== id || message?.event.type !== 'user.message' || message.event.processed_at !== null) {
      changed();
    }
  }

  return pendingEventIds;
}

async function assertOnlyPrimary({ transaction, state }: Review) {
  const { id, threadId } = state;
  const primary = await requiredThread(transaction, id, threadId);
  const live = await liveThreadIds(id).allInTransaction(transaction);
  const active = await ActiveNativeSessions.allInTransaction(transaction);

  if (primary.parentId !== null || primary.status !== 'running' || primary.archivedAt !== null) {
    changed();
  }

  if (live.length !== 1 || live[0] !== threadId || (await threadRecords(id).countInTransaction(transaction)) !== 1) {
    changed();
  }

  if (active.length !== 1 || active[0] !== id) {
    changed();
  }

  if (
    (await Children.countInTransaction(transaction)) !== 0 ||
    (await ActiveChildren.countInTransaction(transaction)) !== 0
  ) {
    changed();
  }

  const outcome = await outcomeRecords(id).lastInTransaction(transaction);

  if (outcome?.completed_at === null) {
    changed();
  }
}

async function assertNativeWait({ transaction, state, nativeId }: Review & Pick<Receipt, 'nativeId'>) {
  const { conversation, submission } = state;

  if (conversation === null || submission === null) {
    changed();
  }

  const inbox = await transaction.doc(InboxDoc, conversation);
  const live = await transaction.doc(LiveDoc, conversation);

  if (inbox.items.length !== 0 || live.generation !== undefined || (live.compactions?.length ?? 0) > 0) {
    changed();
  }

  if (live.run?.inputs.length !== 1 || live.run.inputs[0] !== submission || (live.nestedTools?.length ?? 0) > 0) {
    changed();
  }

  const running = live.tools?.filter((tool) => tool.status === 'running');
  const taskId = running?.[0]?.taskId;

  if (running?.length !== 1 || taskId === undefined || String(taskId) !== nativeId) {
    changed();
  }

  // Pi parks the generation on the tool task and returns the tool to pending on a cold open.
  const generation = await transaction.task(live.run.taskId);
  const task = await transaction.task(taskId);

  if (generation?.state.status !== 'waiting' || generation.abortRequested || !generation.state.on.includes(taskId)) {
    changed();
  }

  if (task?.owner !== generation.id || task.abortRequested || task.conversationId !== conversation) {
    changed();
  }

  if (task.state.status !== 'running' && task.state.status !== 'pending') {
    changed();
  }
}

async function assertUnexposedCall({ transaction, state, toolUseId, leaseId }: AssertUnexposedCallInput) {
  const sessionId = state.id;
  const key = JSON.stringify([sessionId, toolUseId]);
  const receipt = workerReceipt({ receipt: await transaction.doc(CallReceipts, key, null), toolUseId });

  const pointer = await transaction.doc(CallReceipts, JSON.stringify([sessionId, 'native', receipt.nativeId]), null);
  const use = await sessionEvents(sessionId).describe(transaction, toolUseId);

  if (pointer.eventId !== toolUseId || use?.threadId !== null || use.event.type !== 'agent.tool_use') {
    changed();
  }

  if (use.event.processed_at === null || use.event['evaluated_permission'] !== 'allow') {
    changed();
  }

  if (leaseId !== null && (await exposedWorkerCall(transaction, { sessionId, leaseId }, toolUseId)) !== null) {
    changed();
  }

  await assertNativeWait({ transaction, state, nativeId: receipt.nativeId });
}

async function assertReviewedMessages({
  transaction,
  state,
  pendingEventIds,
}: Review & Pick<HeldWorkReview, 'pendingEventIds'>) {
  const index = indexedEvents(state.id, null, 'pending');
  const count = await index.countInTransaction(transaction);

  if (state.pendingTail - state.pendingHead !== count || count !== pendingEventIds.length) {
    changed();
  }

  const pending = await index.allInTransaction(transaction);

  for (const [offset, id] of pendingEventIds.entries()) {
    const queued = await transaction.doc(ThreadInputs, inputKey(state.id, state.pendingHead + offset), null);

    if (id !== pending[offset] || queued.eventId !== id) {
      changed();
    }

    const message = await sessionEvents(state.id).describe(transaction, id);

    if (message?.threadId !== null || message.event.type !== 'user.message' || message.event.processed_at !== null) {
      changed();
    }
  }
}

export async function assertHeldWorkCancellation({
  input,
  state,
  transaction,
}: Review & { readonly input: ManagedSessionMutation }): Promise<void> {
  const { sessionId } = input;

  if (!input.isAdmin) {
    failManagedRequest(HttpStatusCode.Forbidden, 'Only a workspace owner can cancel held work');
  }

  const decoded = Schema.decodeUnknownResult(HeldWorkCancellationChanges, { onExcessProperty: 'error' })(input.changes);

  if (decoded._tag === 'Failure') {
    failManagedRequest(HttpStatusCode.BadRequest, 'Invalid held work cancellation');
  }

  const { sequence, toolUseId, leaseId, pendingEventIds } = decoded.success;
  if (
    pendingWorker({ state, sessionId }) !== toolUseId ||
    (await managedEventSequence(transaction, sessionId)) !== sequence
  ) {
    changed();
  }

  const slot = await transaction.doc(Slot);

  if (slot.owner !== null || slot.head !== null || slot.tail !== null) {
    changed();
  }

  const latest = await indexedEvents(sessionId, null, 'processed').lastInTransaction(transaction);

  if (latest !== toolUseId) {
    changed();
  }

  await assertOnlyPrimary({ transaction, state });
  await assertReviewedMessages({ transaction, state, pendingEventIds });
  await assertUnexposedCall({ transaction, state, toolUseId, leaseId });
}
