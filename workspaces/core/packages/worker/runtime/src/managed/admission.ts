import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { hasDedicatedBash } from '@mechane/sandbox-wire';
import { admitChildInput } from './delegation/inputs.ts';
import { validateManagedInputs } from './event-log/inputs.ts';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { appendManagedEvent, processManagedEvent } from './event-log/write.ts';
import { settleWakeCommand } from './exo-command.ts';
import { prepareFailedInputResume } from './failed-input.ts';
import { acceptManagedToolReply, interruptManagedTurn, pendingManagedCall } from './input-turns.ts';
import type { AdmissionSession } from './input-turns.ts';
import { transition } from './lifecycle.ts';
import { defineManagedOutcome, interruptManagedOutcome, validateManagedOutcome } from './outcomes.ts';
import type { ManagedEvent } from './protocol.ts';
import type { ResultSource } from './result-replay.ts';
import { prepareScheduledAdmission } from './routine-admission.ts';
import type { ScheduledScope } from './routine-admission.ts';
import { ensureManagedSessionAvailable, queueInput, sessionState } from './scheduler.ts';
import { applyManagedSystemMessage, validateManagedSystemMessages } from './system-message.ts';
import { readManagedSessionState } from './thread-state.ts';
import { managedInputContent, managedResultContent } from './tool-content.ts';
import { assertWorkerResultExposure } from './worker-exposure.ts';

export function preflightManagedEvents(raw: unknown, isInitial = false) {
  const inputs = validateManagedInputs(raw, isInitial);

  for (const event of inputs) {
    switch (event.type) {
      case 'user.message':
        managedInputContent(event);

        break;
      case 'user.tool_result':
      case 'user.custom_tool_result':
        managedResultContent(event);

        break;
      case 'user.define_outcome':
        validateManagedOutcome(event);

        break;
      case 'system.message':
      case 'user.interrupt':
      case 'user.tool_confirmation':
        break;
    }
  }

  return inputs;
}

type AdmissionScope = ScheduledScope & {
  readonly senderId?: string | undefined;
  readonly failedInputId?: string;
  readonly isBudgetReached?: boolean | undefined;
  readonly isWorkerRecovery?: boolean;
};

type AcceptInputsInput = {
  readonly transaction: Tx;
  readonly scope: AdmissionScope;
  readonly inputs: ReadonlyArray<ManagedInputEvent>;
};

export async function acceptInputs({ transaction, scope, inputs }: AcceptInputsInput) {
  const {
    sessionId,
    threadId,
    workerLeaseId,
    failedInputId,
    isBudgetReached = false,
    isWorkerRecovery = false,
  } = scope;

  await ensureManagedSessionAvailable(transaction, sessionId);

  if (workerLeaseId !== undefined) {
    await assertWorkerResultExposure(transaction, { sessionId, leaseId: workerLeaseId }, inputs);
  }

  const state = await sessionState(transaction, sessionId, threadId);

  const prepared =
    failedInputId === undefined
      ? await prepareScheduledAdmission(transaction, { scope, inputs, state, isBudgetReached })
      : await prepareFailedInputResume({ transaction, failedInputId, inputs, state, isBudgetReached });

  if (prepared.events !== undefined) {
    return [...prepared.events];
  }

  const stableKey = prepared.stableKey;

  if (state.isArchived) {
    failManagedRequest(HttpStatusCode.BadRequest, 'The session has ended');
  }

  if (state.status === 'terminated') {
    const activity = await readManagedSessionState(transaction, sessionId);

    if (activity.status === 'terminated') {
      failManagedRequest(HttpStatusCode.BadRequest, 'The session has ended');
    }
  }

  if (inputs.some((event) => event.type === 'system.message')) {
    await checkSystemMessages({ transaction, state, inputs });
  }

  const batch: Array<ManagedEvent> = [];
  const source = { workerLeaseId, isWorkerRecovery };
  const isDirect = scope.senderId !== undefined && workerLeaseId === undefined && stableKey === undefined;
  const senderId = isDirect && hasDedicatedBash(JSON.parse(state.tools)) ? scope.senderId : undefined;

  for (const event of inputs) {
    if (event.type === 'user.tool_result') {
      const settled = await settleWakeCommand(transaction, { state, event, source, isBudgetReached });

      if (settled !== null) {
        batch.push(settled);

        continue;
      }
    }

    const admitted = await admit(transaction, { state, isBudgetReached, stableKey, source, senderId }, event);

    if (admitted !== null) {
      batch.push(admitted);
    }
  }

  return batch;
}

type CheckSystemMessagesInput = Pick<AcceptInputsInput, 'transaction' | 'inputs'> & {
  readonly state: AdmissionSession;
};

async function checkSystemMessages({ transaction, state, inputs }: CheckSystemMessagesInput) {
  const activity = await readManagedSessionState(transaction, state.id);
  const pending = activity.stop_reason?.['event_ids'];
  const pendingToolIds = new Set<string>();

  if (activity.stop_reason?.['type'] === 'requires_action' && Array.isArray(pending)) {
    for (const id of pending) {
      if (typeof id === 'string') {
        pendingToolIds.add(id);
      }
    }
  }

  validateManagedSystemMessages(inputs, {
    model: state.model,
    pendingToolIds,
    isPrimary: state.id === state.publicSessionId,
  });
}

const workInputs: ReadonlySet<ManagedInputEvent['type']> = new Set([
  'user.message',
  'system.message',
  'user.define_outcome',
]);

type Admission = {
  readonly senderId: string | undefined;
  readonly state: AdmissionSession;
  readonly source: ResultSource;
  readonly isBudgetReached: boolean;
  readonly stableKey?: string | undefined;
};

async function admit(transaction: Tx, context: Admission, event: ManagedInputEvent) {
  const { state, isBudgetReached } = context;

  if (isBudgetReached && workInputs.has(event.type)) {
    failManagedRequest(
      HttpStatusCode.BadRequest,
      'The session has reached its budget. It accepts only user.tool_confirmation, user.tool_result, user.custom_tool_result, and user.interrupt',
    );
  }

  if (isBudgetReached && event.type === 'user.interrupt') {
    const activity = await readManagedSessionState(transaction, state.id);

    if (activity.status === 'idle' && activity.stop_reason?.['type'] === 'budget_reached') {
      return null;
    }
  }

  if (state.id === state.publicSessionId) {
    const child = await admitChildInput(transaction, state.id, event, context.source.workerLeaseId);

    if (child !== null) {
      return child;
    }
  }

  if (state.status === 'terminated') {
    if (
      event.type === 'user.interrupt' &&
      (event.session_thread_id === null || event.session_thread_id === undefined)
    ) {
      const broadcast = await appendManagedEvent(transaction, { sessionId: state.id }, event);

      return { ...broadcast, processed_at: await processManagedEvent(transaction, state.id, broadcast.id) };
    }

    failManagedRequest(HttpStatusCode.BadRequest, 'The primary thread has ended');
  }

  return await acceptPrimaryInput(transaction, context, event);
}

async function acceptPrimaryInput(
  transaction: Tx,
  { state, isBudgetReached, stableKey, source, senderId }: Admission,
  event: ManagedInputEvent,
): Promise<ManagedEvent> {
  switch (event.type) {
    case 'user.define_outcome':
      return await defineManagedOutcome(transaction, state.id, event);
    case 'user.tool_confirmation':
    case 'user.tool_result':
    case 'user.custom_tool_result':
      return await acceptManagedToolReply(transaction, { state, isBudgetReached, source }, event);
    case 'user.interrupt':
      await interruptManagedOutcome(transaction, state.id);

      return await interruptManagedTurn(transaction, state, event);
    case 'system.message': {
      const admitted = await appendManagedEvent(transaction, { sessionId: state.id }, event);

      if (state.pendingHead === state.pendingTail && (state.waiting !== null || state.activeEvent === null)) {
        if (state.conversation === null) {
          throw new Error('Missing managed session conversation');
        }

        await applyManagedSystemMessage(transaction, state.conversation, { event: admitted });

        const processedAt = await processManagedEvent(transaction, state.id, admitted.id);

        return { ...admitted, processed_at: processedAt };
      }

      await queueInput({ transaction, id: state.id, eventId: admitted.id });

      return admitted;
    }
    case 'user.message': {
      if (state.interrupt === null && (await pendingManagedCall(transaction, state))) {
        failManagedRequest(HttpStatusCode.BadRequest, 'Resolve the outstanding tool call before sending a message');
      }

      const admitted = await appendManagedEvent(transaction, { sessionId: state.id, stableKey }, event);

      await queueInput({ transaction, id: state.id, eventId: admitted.id, senderId });

      // An interrupt and its following message have distinct public state transitions.
      if (state.interrupt === null) {
        await transition(transaction, { sessionId: state.id, status: 'running' });
      }

      return admitted;
    }
  }
}
