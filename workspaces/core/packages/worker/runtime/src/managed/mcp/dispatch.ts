import type { ToolExecutionResult, Tx } from '@earendil-works/pi-durable';
import { sessionEvents } from '../event-log/payload-storage.ts';
import { appendManagedEvent } from '../event-log/write.ts';
import { nativeResultContent } from '../large-native-content.ts';
import { transition } from '../lifecycle.ts';
import { resolveToolUseId, waitForNativeDispatch } from '../native-dispatch.ts';
import type { NativeDispatch } from '../native-dispatch.ts';
import type { ManagedToolCall } from '../pi-tools.ts';
import type { ManagedEvent } from '../protocol.ts';
import { CallReceipts, release, sessionState, Slot } from '../scheduler.ts';
import type { ManagedToolEvaluation } from '../tools/auto-policy.ts';
import { callManagedMcpTool } from './client.ts';
import { currentMcpSetting } from './registry.ts';
import { managedMcpFailure } from './result.ts';
import type { ManagedMcpContext, ManagedMcpResult } from './types.ts';

type McpDispatch = NativeDispatch & { readonly runtime: ManagedMcpContext };

type StagedCall = {
  readonly serverName: string;
  readonly evaluation: ManagedToolEvaluation;
  readonly pointerKey: string;
};

function receiptKey(sessionId: string, id: string): string {
  return JSON.stringify([sessionId, id]);
}

async function stageCall(
  transaction: Tx,
  call: ManagedToolCall,
  { serverName, evaluation, pointerKey }: StagedCall,
): Promise<string> {
  const state = await sessionState(transaction, call.sessionId);
  const pointer = await transaction.doc(CallReceipts, pointerKey, null);

  if (pointer.eventId !== '') {
    return pointer.eventId;
  }

  const slot = await transaction.doc(Slot);

  const hasActiveEvent = state.activeEvent !== null && !state.isArchived && state.exoFinishResultId === undefined;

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
  { call, harness, context, withDispatchAdmission }: McpDispatch,
  useId: string,
  signal: AbortSignal,
): Promise<boolean> {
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

      return { reply, finishId: state.exoFinishResultId };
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

type NativeMcpResultInput = {
  readonly event: ManagedEvent;
  readonly large?: boolean;
  readonly finishId: string | undefined;
};

function nativeMcpResult({ event, large, finishId }: NativeMcpResultInput): ToolExecutionResult {
  const result = nativeResultContent(event, large);

  if (event.id === finishId) {
    return { ...result, control: { terminate: true } };
  }

  return result;
}

type RecordResultInput = {
  readonly request: McpDispatch;
  readonly useId: string;
  readonly result: ManagedMcpResult;
  readonly isSealedFinish?: boolean;
};

async function recordResult({ request, useId, result, isSealedFinish = false }: RecordResultInput) {
  const { harness, call, context } = request;

  return await harness.commit(async (transaction) => {
    const state = await sessionState(transaction, call.sessionId);
    const receipt = await transaction.doc(CallReceipts, receiptKey(state.id, useId), null);

    if (receipt.stage === 'complete' && receipt.resultId !== '') {
      const existing = await sessionEvents(state.id).describe(transaction, receipt.resultId);

      if (existing?.event.type === 'agent.mcp_tool_result') {
        return nativeMcpResult({ ...existing, finishId: state.exoFinishResultId });
      }
    }

    const event = await appendManagedEvent(
      transaction,
      { sessionId: state.id, stableKey: `mcp-result:${call.nativeId}` },
      { type: 'agent.mcp_tool_result', mcp_tool_use_id: useId, ...result },
    );

    receipt.resultId = event.id;
    receipt.stage = 'complete';

    if (isSealedFinish && !result.is_error) {
      state.exoFinishResultId = event.id;
    }

    if (state.waiting === useId) {
      state.waiting = null;
    }

    return nativeMcpResult({ event, finishId: state.exoFinishResultId });
  }, context);
}

type StageMcpDispatchInput = Pick<RecordResultInput, 'request'>;

async function stageMcpDispatch({ request }: StageMcpDispatchInput) {
  const { call, runtime } = request;
  const serverName = call.mcpServerName;

  if (serverName === undefined || serverName === '') {
    throw new Error('MCP call is missing its server');
  }

  const useId = await resolveToolUseId(request, (transaction, pointerKey, evaluation) => {
    if (evaluation === null) {
      throw new Error('MCP calls require a permission policy');
    }

    return stageCall(transaction, call, { serverName, evaluation, pointerKey });
  });

  request.wake();

  return { useId, serverName, call, runtime };
}

export async function executeManagedMcpCall(request: McpDispatch): Promise<ToolExecutionResult> {
  const { useId, serverName, call, runtime } = await stageMcpDispatch({ request });

  return await waitForNativeDispatch(request, async (signal) => {
    const prior = await previousCall(request, useId);

    if (prior.reply?.event.type === 'agent.mcp_tool_result') {
      return nativeMcpResult({ ...prior.reply, finishId: prior.finishId });
    }

    if (prior.reply !== null) {
      const result = managedMcpFailure('Permission denied for the MCP tool call.');

      return await recordResult({ request, useId, result });
    }

    if (prior.started) {
      const message = 'A previous MCP dispatch has no confirmed result. Check the external state before retrying.';
      const result = managedMcpFailure(message);

      return await recordResult({ request, useId, result });
    }

    if (await request.isDispatchHeld()) {
      return null;
    }

    const reply = await callManagedMcpTool({
      context: { ...runtime, signal },
      serverName,
      name: call.name,
      input: call.input,
      claimDispatch: () => claimDispatch(request, useId, signal),
    });

    if (reply === null) {
      return null;
    }

    const { isSealedFinish = false, ...result } = reply;

    return await recordResult({ request, useId, result, isSealedFinish });
  });
}
