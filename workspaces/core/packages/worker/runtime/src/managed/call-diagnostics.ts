import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { decodeManagedInput } from '@mechane/model-gateway';
import { Schema } from 'effect';
import type { ActorRecordReader } from '../actor/record-store.ts';
import { CallInspection, CallSnapshot, unknownCall } from './call-diagnostic-protocol.ts';
import type { ManagedAgentRuntime } from './client.ts';
import { delegatedCalls } from './delegation/inputs.ts';
import { Origins } from './delegation/receiver-origin.ts';
import { Children } from './delegation/records.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { inspectHeldWork } from './held-work-cancellation.ts';
import { ActiveNativeSessions, CallReceipts, Sessions } from './scheduler.ts';
import type { SessionMeta } from './store/session-meta.ts';
import { liveThreadIds } from './thread-records.ts';
import { isWorkerCallReady } from './worker-demand.ts';
import { readWorkerExposure } from './worker-exposure.ts';

type Delegate = (agentId: string) => Pick<ManagedAgentRuntime, 'delegateCallDiagnostic'>;

type Inspection = {
  readonly method: string;
  readonly reader: ActorRecordReader;
  readonly meta: SessionMeta;
  readonly delegate: Delegate;
  readonly input: unknown;
};

type Local = Pick<Inspection, 'reader' | 'meta'> & Pick<CallSnapshot, 'thread' | 'threadId'>;
type Receipt = ReturnType<typeof CallReceipts.definition.initial>;
type ChildLookup = Pick<Inspection, 'reader' | 'meta' | 'delegate'> & { readonly threadId: string };

function dispatchStarted(call: Receipt): boolean | null {
  if (call.wakeCommand !== undefined || call.nativeKind === 'mcp') {
    return call.hasStartedDispatch === true;
  }

  // Ordinary worker exposure predates execution. It cannot prove whether the command ran.
  return null;
}

function unpublishedCall(
  identity: Pick<CallSnapshot, 'thread' | 'threadId'>,
  isHeld: boolean,
  kind: CallSnapshot['kind'] = 'custom',
): CallSnapshot {
  return {
    ...identity,
    toolUseId: null,
    kind: isHeld ? kind : 'none',
    stage: isHeld ? 'held' : 'none',
    requestedAt: null,
    exposure: 'none',
    hasStartedDispatch: isHeld ? false : null,
    outcome: 'none',
    needsComputer: false,
  };
}

async function localCall({ reader, meta, thread, threadId }: Local): Promise<CallSnapshot> {
  const state = await reader.snapshot(Sessions, meta.id, BACKGROUND_CONTEXT);

  if (
    state?.id !== meta.id ||
    state.publicSessionId !== meta.publicId ||
    (threadId !== null && state.threadId !== threadId)
  ) {
    return unknownCall({ thread, threadId });
  }

  const identity = { thread, threadId: state.threadId };
  const toolUseId = state.waiting;
  const isHeld = state.status === 'running' && state.nextDispatchCheckAt != null;

  if (toolUseId === null) {
    return unpublishedCall(identity, isHeld, state.heldKind);
  }

  const key = JSON.stringify([meta.id, toolUseId]);
  const call = await reader.snapshot(CallReceipts, key, BACKGROUND_CONTEXT);

  if (call?.eventId !== toolUseId || (call.stage === 'complete') !== (call.resultId !== '')) {
    return unknownCall(identity);
  }

  const kind = call.nativeKind;

  if (kind !== 'worker' && kind !== 'mcp' && kind !== 'custom') {
    return unknownCall(identity);
  }

  const active = await ActiveNativeSessions.get(reader, meta.id);
  const event = await sessionEvents(meta.id).inspect(reader, toolUseId);
  const needsComputer =
    active === meta.id && !state.isArchived && call.nativeKind === 'worker' && isWorkerCallReady(call);

  return {
    ...identity,
    toolUseId,
    kind,
    stage: isHeld && kind === 'mcp' ? 'held' : call.stage,
    requestedAt: event?.event.processed_at ?? null,
    exposure: 'none',
    hasStartedDispatch: dispatchStarted(call),
    outcome: call.stage === 'complete' ? 'recorded' : 'none',
    needsComputer,
  };
}

async function delegatedCall({ reader, meta, delegate, threadId }: ChildLookup): Promise<CallSnapshot> {
  const missing = unknownCall({ thread: 'delegated', threadId });

  try {
    const child = await Children.get(reader, threadId);

    if (child === undefined || !child.isOpened || child.retirement !== 'live') {
      return missing;
    }

    const { origin } = child;

    if (
      origin.threadId !== threadId ||
      origin.sessionId !== meta.id ||
      origin.workspaceId !== meta.scope.workspaceId ||
      origin.agentId !== meta.scope.agentId
    ) {
      return missing;
    }

    const target = delegate(origin.childAgentId);
    const call = await target.delegateCallDiagnostic(origin);

    if (call.thread !== 'delegated' || call.threadId !== threadId) {
      return missing;
    }

    if (call.toolUseId !== null) {
      const relay = await delegatedCalls(meta.id).get(reader, call.toolUseId);

      // The public session can have accepted the result while the child still awaits delivery.
      if (relay?.isComplete === true && relay.result !== null) {
        return { ...call, outcome: 'recorded', needsComputer: false };
      }
    }

    return call;
  } catch {
    return missing;
  }
}

type PublicCall = { readonly reader: ActorRecordReader; readonly request: CallInspection; readonly call: CallSnapshot };

async function withExposure({ reader, request, call }: PublicCall): Promise<CallSnapshot> {
  if (call.kind !== 'worker' || call.toolUseId === null) {
    return call;
  }

  if (request.leaseId === null) {
    return { ...call, exposure: 'unexposed' };
  }

  const lease = { sessionId: request.sessionId, leaseId: request.leaseId };
  const wasExposed = await readWorkerExposure({ reader, lease, toolUseId: call.toolUseId });

  if (wasExposed) {
    return { ...call, exposure: 'exposed' };
  }

  return { ...call, exposure: 'unexposed' };
}

export async function inspectManagedCalls({ reader, meta, delegate, method, input }: Inspection): Promise<Response> {
  if (meta.origin !== null) {
    const owner = await reader.snapshot(Origins, meta.id, BACKGROUND_CONTEXT);
    const identity = { thread: 'delegated', threadId: meta.id } as const;

    if (owner?.identity !== meta.origin || owner.state !== 'active') {
      return Response.json(unknownCall(identity));
    }

    return Response.json(await localCall({ ...identity, reader, meta }));
  }

  const request = decodeManagedInput(CallInspection, input);
  if (method === 'inspectHeldWork') {
    return Response.json(await inspectHeldWork({ reader, ...request }));
  }

  const primary = await localCall({ reader, meta, thread: 'primary', threadId: null });

  if (primary.threadId === null) {
    return Response.json([primary]);
  }

  const live = await liveThreadIds(meta.id).all(reader);
  const children = live.filter((id) => id !== primary.threadId);
  const calls = await Promise.all(children.map((threadId) => delegatedCall({ reader, meta, delegate, threadId })));
  const diagnostics = await Promise.all([primary, ...calls].map((call) => withExposure({ reader, request, call })));

  return Response.json(Schema.encodeSync(Schema.Array(CallSnapshot))(diagnostics));
}
