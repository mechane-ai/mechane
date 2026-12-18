import { managedSessionName } from '@mechane/agent-slot';
import { failManagedRequest, ManagedRuntimeError, ManagedRuntimeFailureWire } from '@mechane/model-gateway';
import { HeldWorkReview } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { captureBefore } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import { inspectionStub } from '../actor/identity.ts';
import type { SessionNamespace } from '../actor/identity.ts';
import { CallSnapshot, unknownCall } from './call-diagnostic-protocol.ts';
import type { CallInspection } from './call-diagnostic-protocol.ts';
import type {
  ManagedDelegationBudgetUpdate,
  ManagedDelegationLeaseLoss,
  ManagedDelegationOpen,
  ManagedDelegationOrigin,
  ManagedDelegationRead,
  ManagedDelegationSend,
} from './delegation/protocol.ts';
import { ManagedDelegationPage } from './delegation/protocol.ts';
import { isInspection, managedActorUrl, managedInspectionUrl } from './identity.ts';
import type { ManagedDelegationPreview } from './preview-coordinates.ts';
import {
  admissionMethod,
  ManagedAgentScope,
  ManagedEvent,
  ManagedEventPage,
  ManagedSessionState,
  ManagedSessionThread,
  ManagedThreadPage,
  ManagedWakeCommand,
  ManagedWireObject,
} from './protocol.ts';
import type {
  ManagedEventPageInput,
  ManagedExoWake,
  ManagedSessionMutation,
  ManagedSessionOpen,
  ManagedSessionReference,
  ManagedSessionSend,
  ManagedSessionThreadReference,
  ManagedStreamInput,
  ManagedThreadPageInput,
  ManagedWakeClaim,
  ManagedWorkerLease,
} from './protocol.ts';

type DelegationStreamInput = ManagedDelegationPreview & { readonly signal?: AbortSignal | undefined };

type FetchMethodInput = {
  readonly targetId: string;
  readonly method: string;
  readonly input: unknown;
  readonly signal?: AbortSignal | undefined;
};

type CallMethodInput<T> = FetchMethodInput & { readonly output: Schema.Codec<T, unknown> };

type DiagnosticInput<T> = CallMethodInput<T> & { readonly span: Duration.Duration; readonly unavailable: () => T };

const INSPECTION_TIMEOUT = Duration.seconds(3);
// Leave the public session time to return its other threads when a child is unreachable.
const CHILD_INSPECTION_TIMEOUT = Duration.seconds(2);
const Acknowledged = Schema.Boolean;

function actorClient(sessions: SessionNamespace, scope: ManagedAgentScope) {
  const validated = Schema.decodeUnknownSync(ManagedAgentScope)(scope);

  async function fetchMethod({ targetId, method, input, signal }: FetchMethodInput): Promise<Response> {
    const name = managedSessionName({ workspaceId: validated.workspaceId, id: targetId });
    const isPassive = isInspection(method);
    const stub = isPassive ? inspectionStub({ sessions, name }) : sessions.getByName(name);

    const request = new Request(isPassive ? managedInspectionUrl : managedActorUrl, {
      method: HttpMethod.Post,
      headers: { [HttpHeader.ContentType]: MediaType.Json },
      body: JSON.stringify({ scope: validated, method, input }),
      signal: signal ?? new AbortController().signal,
    });

    const response = await stub.fetch(request);

    if (!response.ok) {
      const result = Schema.decodeUnknownResult(ManagedRuntimeFailureWire)(await response.json());

      if (result._tag === 'Success') {
        throw new ManagedRuntimeError(result.success);
      }

      throw new Error('The managed agent returned an invalid failure');
    }

    return response;
  }

  async function call<T>({ output, ...request }: CallMethodInput<T>): Promise<T> {
    const response = await fetchMethod(request);

    return Schema.decodeUnknownSync(output)(await response.json());
  }

  return { fetchMethod, call };
}

function diagnosticClient(call: ReturnType<typeof actorClient>['call']) {
  async function inspect<T>({ span, unavailable, ...request }: DiagnosticInput<T>): Promise<T> {
    const stop = new AbortController();
    const promise = call({ ...request, signal: stop.signal });
    const outcome = await captureBefore({ promise, span });

    if (Option.isNone(outcome)) {
      stop.abort();

      return unavailable();
    }

    return Result.getOrElse(outcome.value, unavailable);
  }

  return {
    inspectHeldWork: (input: CallInspection) =>
      inspect({
        targetId: input.sessionId,
        method: 'inspectHeldWork',
        input,
        output: HeldWorkReview,
        span: INSPECTION_TIMEOUT,
        unavailable: () => failManagedRequest(HttpStatusCode.Conflict, 'The held worker wait could not be verified'),
      }),
    callDiagnostics: (input: CallInspection) =>
      inspect({
        targetId: input.sessionId,
        method: 'callDiagnostics',
        input,
        output: Schema.NonEmptyArray(CallSnapshot),
        span: INSPECTION_TIMEOUT,
        unavailable: () => [unknownCall({ thread: 'primary', threadId: null })] as const,
      }),
    delegateCallDiagnostic: (input: ManagedDelegationOrigin) =>
      inspect({
        targetId: input.threadId,
        method: 'delegateCallDiagnostic',
        input,
        output: CallSnapshot,
        span: CHILD_INSPECTION_TIMEOUT,
        unavailable: () => unknownCall({ thread: 'delegated', threadId: input.threadId }),
      }),
  };
}

export function createManagedAgentRuntime(sessions: SessionNamespace, scope: ManagedAgentScope) {
  const { call, fetchMethod } = actorClient(sessions, scope);

  return {
    ...diagnosticClient(call),
    claimWakeCommand: (input: ManagedWakeClaim) =>
      call({ targetId: input.sessionId, method: 'claimWakeCommand', input, output: ManagedWakeCommand }),
    loseWorkerLease: async (input: ManagedWorkerLease): Promise<void> => {
      await call({ targetId: input.sessionId, method: 'loseWorkerLease', input, output: Schema.Null });
    },
    delegateDelete: (input: ManagedDelegationOrigin) =>
      call({ targetId: input.threadId, method: 'delegateDelete', input, output: Acknowledged }),
    delegateStop: (input: ManagedDelegationOrigin) =>
      call({ targetId: input.threadId, method: 'delegateStop', input, output: Acknowledged }),
    delegateLoseWorkerLease: (input: ManagedDelegationLeaseLoss) =>
      call({
        targetId: input.origin.threadId,
        method: 'delegateLoseWorkerLease',
        input,
        output: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
      }),
    delegatePreviews: ({ signal, ...input }: DelegationStreamInput) =>
      fetchMethod({ targetId: input.origin.threadId, method: 'delegatePreviews', input, signal }),
    delegateOpen: (input: ManagedDelegationOpen) =>
      call({ targetId: input.origin.threadId, method: 'delegateOpen', input, output: ManagedSessionState }),
    delegateUpdateBudget: (input: ManagedDelegationBudgetUpdate) =>
      call({ targetId: input.origin.threadId, method: 'delegateUpdateBudget', input, output: Schema.Null }),
    delegateRead: (input: ManagedDelegationRead) =>
      call({ targetId: input.origin.threadId, method: 'delegateRead', input, output: ManagedDelegationPage }),
    delegateSend: (input: ManagedDelegationSend) =>
      call({ targetId: input.origin.threadId, method: 'delegateSend', input, output: Schema.Array(ManagedEvent) }),
    open: (input: ManagedSessionOpen) =>
      call({ targetId: input.sessionId, method: 'open', input, output: ManagedSessionState }),
    send: (input: ManagedSessionSend) =>
      call({ targetId: input.sessionId, method: admissionMethod(input), input, output: Schema.Array(ManagedEvent) }),
    exoWake: (input: ManagedExoWake) =>
      call({ targetId: input.sessionId, method: 'exoWake', input, output: Schema.Array(ManagedEvent) }),
    read: (input: ManagedSessionReference) =>
      call({ targetId: input.sessionId, method: 'read', input, output: ManagedSessionState }),
    events: (input: ManagedEventPageInput) =>
      call({ targetId: input.sessionId, method: 'events', input, output: ManagedEventPage }),
    threads: (input: ManagedThreadPageInput) =>
      call({ targetId: input.sessionId, method: 'threads', input, output: ManagedThreadPage }),
    thread: (input: ManagedSessionThreadReference) =>
      call({ targetId: input.sessionId, method: 'thread', input, output: ManagedSessionThread }),
    archiveThread: (input: ManagedSessionThreadReference) =>
      call({ targetId: input.sessionId, method: 'archiveThread', input, output: ManagedSessionThread }),
    mutateSession: (input: ManagedSessionMutation) =>
      call({ targetId: input.sessionId, method: 'mutateSession', input, output: Schema.NullOr(ManagedWireObject) }),
    stream: ({ signal, ...input }: ManagedStreamInput) =>
      fetchMethod({ targetId: input.sessionId, method: 'stream', input, signal }),
  };
}

export type ManagedAgentRuntime = ReturnType<typeof createManagedAgentRuntime>;
