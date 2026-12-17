import { LiveDoc } from '@earendil-works/pi-durable';
import type { ConversationId, LiveState, SubmissionId, TaskId, Tx } from '@earendil-works/pi-durable';
import { queueChildBudgets } from './delegation/budget-update.ts';
import { transition } from './lifecycle.ts';
import { enqueue, release, sessionState } from './scheduler.ts';
import { reconcileManagedSessionStatus } from './thread-state.ts';

// Missing usage can put a session over budget even though the request was sent.
// Only the admission refusal for this submission permits a later continuation.
export async function refusedForBudget(transaction: Tx, live: LiveState, id: SubmissionId) {
  const failure = live.runFailure;

  if (failure?.reason !== 'model_error' || !failure.inputs.includes(id)) {
    return false;
  }

  return failure.detail === 'session_budget' || (await summaryRefusedForBudget(transaction, live, failure.taskId));
}

// A blocking summary can fail on the budget before the parent records its own
// failure. Pi can also preserve the original context overflow on the parent.
export async function summaryRefusedForBudget(transaction: Tx, live: LiveState, parent: TaskId) {
  const summary = live.compactionFailure;

  if (summary?.error !== 'Summarization failed: session_budget') {
    return false;
  }

  const task = await transaction.task(summary.taskId);

  return task?.owner === parent;
}

export async function restorePausedSubmission(transaction: Tx, sessionId: string, conversationId: ConversationId) {
  const state = await sessionState(transaction, sessionId);

  if (state.waiting !== null) {
    return false;
  }

  // Earlier workers cleared the submission when pausing a failed turn.
  // Recover its original failure before deciding whether to continue.
  const live = await transaction.doc(LiveDoc, conversationId);
  const submission = live.runFailure?.inputs.at(-1);

  if (submission === undefined || live.runFailure?.reason !== 'model_error') {
    throw new Error('The paused input has no native failure receipt');
  }

  state.submission = submission;

  return true;
}

export async function pauseManagedBudget(transaction: Tx, id: string): Promise<void> {
  const state = await sessionState(transaction, id);
  state.isBudgetReached = true;

  await release(transaction, id);
  await transition(transaction, { sessionId: id, status: 'idle', reason: { type: 'budget_reached' } });
}

export async function resumeManagedBudget(transaction: Tx, id: string): Promise<void> {
  const state = await sessionState(transaction, id);

  await applyManagedBudgetRevision(transaction, {
    sessionId: id,
    revision: state.budgetRevision + 1,
    isReached: false,
  });
}

type BudgetRevision = { readonly sessionId: string; readonly revision: number; readonly isReached: boolean };

export async function applyManagedBudgetRevision(transaction: Tx, { sessionId, revision, isReached }: BudgetRevision) {
  const state = await sessionState(transaction, sessionId);

  if (state.budgetRevision >= revision) {
    return;
  }

  state.budgetRevision = revision;

  await queueChildBudgets(transaction, sessionId, revision);

  if (isReached || !state.isBudgetReached) {
    return;
  }

  state.isBudgetReached = false;

  if (state.activeEvent !== null || state.pendingHead < state.pendingTail) {
    await transition(transaction, { sessionId, status: 'running' });
    await enqueue(transaction, sessionId);
  } else {
    await reconcileManagedSessionStatus(transaction, sessionId);
  }
}

export async function settledBudgetSubmission(transaction: Tx, id: SubmissionId | null): Promise<SubmissionId | null> {
  if (id === null) {
    return null;
  }

  const receipt = await transaction.submission(id);

  switch (receipt?.status) {
    case 'done':
    case 'unanswered':
      return receipt.id;
    case 'placed':
    case 'queued':
    case undefined:
      return null;
  }
}
