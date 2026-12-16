import type { ToolExecutionResult, Tx } from '@earendil-works/pi-durable';
import { sessionEvents } from '../event-log/payload-storage.ts';
import { appendManagedEvent } from '../event-log/write.ts';
import { nativeResultContent } from '../large-native-content.ts';
import { transition } from '../lifecycle.ts';
import { waitForNativeDispatch } from '../native-dispatch.ts';
import type { NativeDispatch } from '../native-dispatch.ts';
import type { ManagedToolCall } from '../pi-tools.ts';
import { CallReceipts, release, sessionState, Slot } from '../scheduler.ts';
import type { ManagedToolEvaluator } from '../tools/auto-policy.ts';
import { callManagedMcpTool } from './client.ts';
import { currentMcpSetting } from './registry.ts';
import { managedMcpFailure } from './result.ts';
import type { ManagedMcpContext, ManagedMcpResult } from './types.ts';

type McpDispatch = NativeDispatch & {
  readonly runtime: ManagedMcpContext;
  readonly currentEpoch: () => Promise<number>;
};

type Evaluation = NonNullable<Awaited<ReturnType<ManagedToolEvaluator>>>;

function receiptKey(sessionId: string, id: string): string {
  return JSON.stringify([sessionId, id]);
}

function nativeKey(call: ManagedToolCall): string {
  return JSON.stringify([call.sessionId, 'native', call.nativeId]);
}

async function stageCall(
  transaction: Tx,
  call: ManagedToolCall,
  { serverName, evaluation }: { readonly serverName: string; readonly evaluation: Evaluation },
): Promise<string> {
  const state = await sessionState(transaction, call.sessionId);
  const pointer = await transaction.doc(CallReceipts, nativeKey(call), null);

  if (pointer.eventId !== '') {
    return pointer.eventId;
  }

  const slot = await transaction.doc(Slot);

  const hasActiveEvent = state.activeEvent !== null && !state.isArchived;

  if (!hasActiveEvent || state.interrupt !== null || slot.owner !== state.id) {
    throw new Error('The MCP execution has ended');
  }

  const use = await appendManagedEvent(
    transaction,
    { sessionId: state.id, stableKey: `mcp-use:${call.nativeId}` },
    { type: 'agent.mcp_tool_use', mcp_server_name: serverName, name: call.name, input: call.input, ...evaluation },
  );

  const receipt = await transaction.doc(CallReceipts, receiptKey(state.id, use.id), null);
  const isApprovalRequired = evaluation.evaluated_permission === 'ask';

  Object.assign(receipt, {
    eventId: use.id,
    nativeId: call.nativeId,
    nativeKind: 'mcp',
    stage: 'result',
    resultId: '',
  });

  pointer.eventId = use.id;

  if (evaluation.evaluated_permission === 'deny') {
    const result = await appendManagedEvent(
      transaction,
      { sessionId: state.id, stableKey: `mcp-result:${call.nativeId}` },
      {
        type: 'agent.mcp_tool_result',
        mcp_tool_use_id: use.id,
        ...managedMcpFailure('The permission policy denied this MCP tool call.'),
      },
    );

    receipt.stage = 'complete';
    receipt.resultId = result.id;

    return use.id;
  }

  state.waiting = use.id;

  if (isApprovalRequired) {
    receipt.stage = 'approval';

    await transition(transaction, {
      sessionId: state.id,
      status: 'idle',
      reason: { type: 'requires_action', event_ids: [use.id] },
    });
    await release(transaction, state.id);
  }

  return use.id;
}

async function claimDispatch(
  { call, harness, context, currentEpoch, withDispatchAdmission }: McpDispatch,
  useId: string,
  signal: AbortSignal,
): Promise<boolean> {
  await currentEpoch();

  const admission = await withDispatchAdmission(async () => {
    return await harness.commit(async (transaction) => {
      signal.throwIfAborted();

      const state = await sessionState(transaction, call.sessionId);
      const receipt = await transaction.doc(CallReceipts, receiptKey(state.id, useId), null);
      const slot = await transaction.doc(Slot);
      const setting = currentMcpSetting(state.tools, call.mcpServerName ?? '', call.name);

      const isEnabled = setting?.enabled === true && setting.permission_policy.type === call.policy;
      const isActive = state.mutationId === null && !state.isArchived && state.interrupt === null;
      const isOwner = state.waiting === useId && slot.owner === state.id;
      const isUndispatched = receipt.stage === 'result' && receipt.hasStartedDispatch !== true;
      const hasAuthority = isEnabled && isActive;

      if (!hasAuthority || !isOwner || !isUndispatched) {
        throw new Error('The MCP call is no longer authorized');
      }

      receipt.hasStartedDispatch = true;

      return true;
    }, context);
  });

  return admission === true;
}

async function previousCall({ harness, call, context }: McpDispatch, useId: string) {
  return await harness.commit(async (transaction) => {
    const state = await sessionState(transaction, call.sessionId);
    const slot = await transaction.doc(Slot);

    if (state.isArchived || slot.owner !== state.id) {
      throw new Error('The MCP call lost its execution slot');
    }

    const receipt = await transaction.doc(CallReceipts, receiptKey(state.id, useId), null);

    if (receipt.stage === 'complete') {
      const reply = await sessionEvents(state.id).describe(transaction, receipt.resultId);

      if (reply === undefined) {
        throw new Error('Missing recorded MCP result');
      }

      return { reply, started: false };
    }

    if (receipt.stage !== 'result' || state.waiting !== useId) {
      throw new Error('The MCP call requires approval');
    }

    if (state.interrupt !== null && receipt.hasStartedDispatch !== true) {
      throw new Error('The MCP call was interrupted before dispatch');
    }

    return { reply: null, started: receipt.hasStartedDispatch === true };
  }, context);
}

async function recordResult({ harness, call, context }: McpDispatch, useId: string, result: ManagedMcpResult) {
  return await harness.commit(async (transaction) => {
    const state = await sessionState(transaction, call.sessionId);
    const receipt = await transaction.doc(CallReceipts, receiptKey(state.id, useId), null);

    if (receipt.stage === 'complete' && receipt.resultId !== '') {
      const existing = await sessionEvents(state.id).describe(transaction, receipt.resultId);

      if (existing?.event.type === 'agent.mcp_tool_result') {
        return nativeResultContent(existing.event, existing.large);
      }
    }

    const event = await appendManagedEvent(
      transaction,
      { sessionId: state.id, stableKey: `mcp-result:${call.nativeId}` },
      { type: 'agent.mcp_tool_result', mcp_tool_use_id: useId, ...result },
    );

    receipt.resultId = event.id;
    receipt.stage = 'complete';

    if (state.waiting === useId) {
      state.waiting = null;
    }

    return nativeResultContent(event);
  }, context);
}

export async function executeManagedMcpCall(request: McpDispatch): Promise<ToolExecutionResult> {
  const { harness, call, context, wake, exclusive, evaluate } = request;
  const serverName = call.mcpServerName;

  if (serverName === undefined || serverName === '') {
    throw new Error('MCP call is missing its server');
  }

  const useId = await exclusive(context.abortSignal, async () => {
    const existing = await harness.commit(async (transaction) => {
      const entry = await transaction.doc(CallReceipts, nativeKey(call), null);

      return entry.eventId;
    }, context);

    if (existing !== '') {
      return existing;
    }

    const evaluation = await evaluate(call, context);

    if (evaluation === null) {
      throw new Error('MCP calls require a permission policy');
    }

    return await harness.commit((transaction) => stageCall(transaction, call, { serverName, evaluation }), context);
  });

  wake();

  return await waitForNativeDispatch(request, async (signal) => {
    const prior = await previousCall(request, useId);

    if (prior.reply?.event.type === 'agent.mcp_tool_result') {
      return nativeResultContent(prior.reply.event, prior.reply.large);
    }

    if (prior.reply !== null) {
      return await recordResult(request, useId, managedMcpFailure('Permission denied for the MCP tool call.'));
    }

    if (prior.started) {
      const unknown = managedMcpFailure(
        'A previous MCP dispatch has no confirmed result. Check the external state before retrying.',
      );

      return await recordResult(request, useId, unknown);
    }

    if (await request.isDispatchHeld()) {
      return null;
    }

    const result = await callManagedMcpTool({
      context: { ...request.runtime, signal },
      serverName,
      name: call.name,
      input: call.input,
      claimDispatch: () => claimDispatch(request, useId, signal),
    });

    if (result === null) {
      return null;
    }

    return await recordResult(request, useId, result);
  });
}
