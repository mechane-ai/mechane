import type { ToolExecutionResult, Tx } from '@earendil-works/pi-durable';
import { sessionEvents } from './event-log/payload-storage.ts';
import { appendManagedEvent } from './event-log/write.ts';
import { nativeResultContent } from './large-native-content.ts';
import { transition } from './lifecycle.ts';
import { waitForNativeDispatch } from './native-dispatch.ts';
import type { NativeDispatch } from './native-dispatch.ts';
import { waitForOwner } from './ownership.ts';
import type { ManagedToolCall } from './pi-tools.ts';
import { CallReceipts, release, sessionState, Slot } from './scheduler.ts';
import type { ManagedToolEvaluation } from './tools/auto-policy.ts';

function deniedMessage(message: unknown): string {
  if (typeof message === 'string') {
    return message;
  }

  return 'Permission denied';
}

async function denyTool(transaction: Tx, call: ManagedToolCall, useId: string) {
  const result = await appendManagedEvent(
    transaction,
    { sessionId: call.sessionId, stableKey: `denied:${call.nativeId}` },
    {
      type: 'agent.tool_result',
      tool_use_id: useId,
      is_error: true,
      content: [{ type: 'text', text: `Permission to use ${call.name} has been denied.` }],
    },
  );

  return result.id;
}

async function registerTool(
  transaction: Tx,
  call: ManagedToolCall,
  useId: string,
  evaluation: ManagedToolEvaluation | null,
): Promise<void> {
  const receipt = await transaction.doc(CallReceipts, JSON.stringify([call.sessionId, useId]), null);
  receipt.eventId = useId;
  receipt.nativeId = call.nativeId;
  receipt.nativeKind = call.kind;

  if (evaluation?.evaluated_permission === 'deny') {
    receipt.resultId = await denyTool(transaction, call, useId);
    receipt.stage = 'complete';

    return;
  }

  const state = await sessionState(transaction, call.sessionId);
  state.waiting = useId;
  receipt.stage = 'result';

  if (evaluation?.evaluated_permission === 'ask') {
    receipt.stage = 'approval';
  }

  if (receipt.stage === 'approval' || call.kind === 'custom') {
    await transition(transaction, {
      sessionId: state.id,
      status: 'idle',
      reason: { type: 'requires_action', event_ids: [useId] },
    });
  }

  await release(transaction, state.id);
}

async function commitTool(
  transaction: Tx,
  call: ManagedToolCall,
  pointerKey: string,
  evaluation: ManagedToolEvaluation | null,
): Promise<string> {
  const state = await sessionState(transaction, call.sessionId);

  if (state.activeEvent === null || state.isArchived || state.interrupt !== null) {
    throw new Error('The tool execution has ended');
  }

  const pointer = await transaction.doc(CallReceipts, pointerKey, null);

  if (pointer.eventId !== '') {
    return pointer.eventId;
  }

  const slot = await transaction.doc(Slot);

  if (slot.owner !== state.id) {
    throw new Error('The session has no execution slot');
  }

  const fields = { type: 'agent.tool_use', name: call.name, input: call.input, ...evaluation };

  if (call.kind === 'custom') {
    fields.type = 'agent.custom_tool_use';
  }

  const event = await appendManagedEvent(
    transaction,
    { sessionId: state.id, stableKey: `tool:${call.nativeId}` },
    fields,
  );

  pointer.eventId = event.id;

  await registerTool(transaction, call, event.id, evaluation);

  return event.id;
}

async function resolveToolUseId(request: NativeDispatch): Promise<string> {
  const { harness, call, context, evaluate, withDispatchAdmission } = request;
  const pointerKey = JSON.stringify([call.sessionId, 'native', call.nativeId]);
  const existing = await harness.snapshot(CallReceipts, pointerKey, context);

  if (existing !== undefined && existing.eventId !== '') {
    return existing.eventId;
  }

  return await waitForNativeDispatch(request, async (signal) => {
    const evaluation = await evaluate(call, context);

    async function publish() {
      return await harness.commit((transaction) => {
        signal.throwIfAborted();

        return commitTool(transaction, call, pointerKey, evaluation);
      }, context);
    }

    if (call.kind === 'worker') {
      return await publish();
    }

    try {
      return await withDispatchAdmission(publish);
    } catch (failure) {
      const published = await harness.snapshot(CallReceipts, pointerKey, context);

      if (published === undefined || published.eventId === '') {
        throw failure;
      }

      return published.eventId;
    }
  });
}

export async function waitManagedTool(request: NativeDispatch): Promise<ToolExecutionResult> {
  const { harness, call, context, wake } = request;

  if (call.kind === 'mcp') {
    throw new Error('MCP tools must use the configured server.');
  }

  const useId = await resolveToolUseId(request);

  wake();
  await waitForOwner(harness, call.sessionId, context);

  return await harness.commit(async (transaction) => {
    const state = await sessionState(transaction, call.sessionId);
    const slot = await transaction.doc(Slot);
    const receipt = await transaction.doc(CallReceipts, JSON.stringify([state.id, useId]), null);

    const isEnded = state.interrupt !== null || state.isArchived;

    if (slot.owner !== state.id || receipt.stage !== 'complete' || isEnded) {
      throw new Error('The session has no authorized tool result');
    }

    const record = await sessionEvents(state.id).describe(transaction, receipt.resultId);

    if (record === undefined) {
      throw new Error('Missing tool result');
    }

    if (state.waiting === useId) {
      state.waiting = null;
    }

    const result = record.event;

    if (result.type === 'user.tool_confirmation') {
      const message = result['deny_message'];

      return { isError: true, output: [{ type: 'text', text: deniedMessage(message) }] };
    }

    return nativeResultContent(result, record.large);
  }, context);
}
