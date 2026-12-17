import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineDoc, LiveDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Harness, LiveState, SubmissionId, TaskId, Tx } from '@earendil-works/pi-durable';
import type { ControlStore } from '@mechane/control-store';
import type { ManagedExecution } from '@mechane/model-gateway';
import { summaryRefusedForBudget } from './budget-resume.ts';
import { managedOutcomeConversation } from './outcomes.ts';
import { ActiveNativeSessions, Sessions, sessionState, Slot } from './scheduler.ts';

// Pi can resume a request with a different attempt number or context cutoff.
// The task owns its provider receipt until it finishes, including after the public span closes.
const Request = defineDoc<{ readonly attemptId: string | null }>({
  kind: 'managed.provider-request',
  scope: 'task',
  version: 1,
  initial: () => ({ attemptId: null }),
  checkpointWhen: () => true,
});

type Receipts = Pick<ControlStore, 'getProviderAttempt' | 'releaseUnusedProviderAttempt'>;
type WithReceipts = <T>(operation: (store: Receipts) => Promise<T>) => Promise<T>;

type Owner = {
  readonly localId: string;
  readonly scope: { readonly workspaceId: string };
  readonly withControl: WithReceipts;
};

export async function activeModelTask(transaction: Tx, conversation: ConversationId) {
  const live = await transaction.doc(LiveDoc, conversation);

  return live.compactions?.find((compaction) => compaction.blocking)?.taskId ?? live.run?.taskId;
}

function phase(checkpoint: unknown) {
  if (typeof checkpoint === 'object' && checkpoint !== null && 'phase' in checkpoint) {
    return checkpoint.phase;
  }

  return null;
}

function couldHaveDispatched(checkpoint: unknown) {
  const pending = phase(checkpoint);

  if (pending === 'prepare' && typeof checkpoint === 'object' && checkpoint !== null && 'attempt' in checkpoint) {
    return 'overflow' in checkpoint || (typeof checkpoint.attempt === 'number' && checkpoint.attempt > 1);
  }

  return pending === 'request' || pending === 'summarize' || pending === 'retry';
}

type PendingAttempt = { readonly id: string; readonly mechId: string };

// Before task receipts, a failed send could become a budget refusal on the
// next attempt, or even a new continuation of the same input.
async function mayRepeatInput(transaction: Tx, live: LiveState, submission: SubmissionId | null) {
  if (live.runFailure?.reason === 'model_error') {
    return true;
  }

  if (live.run !== undefined && (await summaryRefusedForBudget(transaction, live, live.run.taskId))) {
    return true;
  }

  if (live.run?.turns !== 0 || submission === null) {
    return false;
  }

  const submitted = await transaction.submission(submission);

  return submitted?.type === 'continue';
}

export async function protectLegacyRequests(transaction: Tx) {
  const sessions = new Set(await ActiveNativeSessions.allInTransaction(transaction));
  const slot = await transaction.doc(Slot);

  if (slot.owner !== null) {
    sessions.add(slot.owner);
  }

  for (const id of sessions) {
    const state = await transaction.doc(Sessions, id, null);

    if (state.conversation === null || state.activeEvent === null) {
      continue;
    }

    const conversation = await managedOutcomeConversation(transaction, state);
    const live = await transaction.doc(LiveDoc, conversation);
    const tasks = [live.run?.taskId, ...(live.compactions ?? []).map((entry) => entry.taskId)];

    if (await mayRepeatInput(transaction, live, state.submission)) {
      state.untrackedActivation = state.activation;
    }

    for (const taskId of tasks) {
      if (taskId === undefined) {
        continue;
      }

      const task = await transaction.task(taskId);

      if (couldHaveDispatched(task?.state.checkpoint)) {
        // Earlier workers could close the public span before Pi checkpointed the result.
        state.untrackedActivation = state.activation;
      }
    }
  }
}

// A mark can race the read. Only the row-locked reserved → released transition
// proves that this attempt can no longer enter the transport.
async function retireUnsentRequest(
  withControl: WithReceipts,
  scope: PendingAttempt & { readonly workspaceId: string },
): Promise<boolean> {
  return await withControl(async (store) => {
    const previous = await store.getProviderAttempt(scope);

    if (previous?.state === 'dispatched' || previous?.state === 'settled') {
      return false;
    }

    if (previous?.state === 'reserved') {
      await store.releaseUnusedProviderAttempt({ ...scope, requestFingerprint: previous.requestFingerprint });
    }

    return true;
  });
}

async function claim(transaction: Tx, localId: string, execution: ManagedExecution) {
  const state = await sessionState(transaction, localId);
  const conversation = await managedOutcomeConversation(transaction, state);
  const taskId = await activeModelTask(transaction, conversation);

  if (state.activation !== execution.activationId || taskId === undefined || taskId !== execution.nativeTaskId) {
    throw new Error('The native task no longer owns the request');
  }

  const task = await transaction.task(taskId);

  if (task?.state.status !== 'running' || task.abortRequested || task.conversationId !== conversation) {
    throw new Error('The native model request stopped');
  }

  const pending = phase(task.state.checkpoint);

  if (pending !== 'request' && pending !== 'summarize') {
    throw new Error('The native task is not requesting a model');
  }

  if (state.untrackedActivation === state.activation) {
    return null;
  }

  // A blocking summary may follow a confirmed overflow, never an unresolved parent send.
  if (task.owner !== undefined) {
    const parent = await transaction.doc(Request, task.owner);

    if (parent.attemptId !== null) {
      return null;
    }
  }

  const request = await transaction.doc(Request, taskId);
  const resumed = request.attemptId !== null;

  request.attemptId ??= crypto.randomUUID();

  return { taskId, id: request.attemptId, resumed };
}

async function replace(harness: Harness, taskId: TaskId, expected: string, next: string | null) {
  await harness.commit(async (transaction) => {
    const request = await transaction.doc(Request, taskId);

    if (request.attemptId !== expected) {
      throw new Error('The native provider receipt changed');
    }

    request.attemptId = next;
  }, BACKGROUND_CONTEXT);
}

export async function prepareNativeAttempt(harness: Harness, owner: Owner, execution: ManagedExecution) {
  const initial = await harness.commit((tx) => claim(tx, owner.localId, execution), BACKGROUND_CONTEXT);

  if (initial === null) {
    return null;
  }

  let id = initial.id;

  if (initial.resumed) {
    const scope = { id, mechId: execution.runtimeMechId, workspaceId: owner.scope.workspaceId };
    if (!(await retireUnsentRequest(owner.withControl, scope))) {
      return null;
    }

    // Only a single dispatcher may ever own a mark and compensate its lost reply.
    id = crypto.randomUUID();
    await replace(harness, initial.taskId, initial.id, id);
  }

  return { id, confirmRejection: () => replace(harness, initial.taskId, id, null) };
}
