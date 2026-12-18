import { managedSessionName } from '@mechane/agent-slot';
import {
  decodeManagedInput,
  failManagedRequest,
  ManagedRuntimeError,
  ManagedRuntimeFailureWire,
} from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { ownsSessionAddress } from '../actor/identity.ts';
import { fingerprint } from '../actor/state.ts';
import type { RuntimeBindings } from '../actor/types.ts';
import { writeActorOperationFailure } from '../output/write-actor-diagnostic.ts';
import {
  ManagedDelegationBudgetUpdate,
  ManagedDelegationLeaseLoss,
  ManagedDelegationOpen,
  ManagedDelegationOrigin,
  ManagedDelegationRead,
  ManagedDelegationSend,
} from './delegation/protocol.ts';
import { assertDelegationOpen, validateScope } from './delegation/receiver-origin.ts';
import { isInspection, managedInspectionUrl } from './identity.ts';
import { managedWriteOperations } from './operations.ts';
import { ManagedDelegationPreview } from './preview-coordinates.ts';
import { ManagedAgentScope, ManagedSessionMutation, ManagedSessionOpen, ManagedSessionReference } from './protocol.ts';
import { sessionMissing } from './store/session-meta.ts';
import type { SessionRoute } from './store/session-meta.ts';

const ManagedEnvelope = Schema.Struct({
  scope: ManagedAgentScope,
  method: Schema.NonEmptyString,
  input: Schema.Unknown,
});

type ManagedEnvelope = typeof ManagedEnvelope.Type;

type RequestTarget = {
  readonly state: Pick<DurableObjectState, 'id'>;
  readonly bindings: RuntimeBindings;
  readonly request: Request;
};

export async function resolveSessionRequest({
  state,
  bindings,
  request,
}: RequestTarget): Promise<ManagedEnvelope & { readonly route: SessionRoute }> {
  const decoded = Schema.decodeUnknownResult(ManagedEnvelope)(await request.json());

  if (decoded._tag === 'Failure') {
    return failManagedRequest(HttpStatusCode.BadRequest, 'Invalid managed agent operation');
  }

  const { scope, method, input } = decoded.success;

  if ((request.url === managedInspectionUrl) !== isInspection(method)) {
    return sessionMissing();
  }

  const route = await managedSessionRoute(scope, method, input);
  const addressName = managedSessionName({ workspaceId: scope.workspaceId, id: route.id });

  if (!ownsSessionAddress({ state, bindings, name: addressName })) {
    return sessionMissing();
  }

  return { scope, method, input, route };
}

export function sessionRequestFailure(failure: unknown): Response {
  if (failure instanceof ManagedRuntimeError) {
    return Response.json(Schema.encodeSync(ManagedRuntimeFailureWire)(failure), { status: failure.status });
  }

  writeActorOperationFailure(failure);

  const safe = new ManagedRuntimeError({
    status: HttpStatusCode.InternalServerError,
    reason: 'The managed agent operation could not finish',
  });

  return Response.json(Schema.encodeSync(ManagedRuntimeFailureWire)(safe), { status: safe.status });
}

function delegatedOrigin(scope: ManagedAgentScope, method: string, input: unknown) {
  switch (method) {
    case 'delegatePreviews':
      return decodeManagedInput(ManagedDelegationPreview, input).origin;
    case 'delegateOpen': {
      const opened = decodeManagedInput(ManagedDelegationOpen, input);

      assertDelegationOpen(scope, opened);

      return opened.origin;
    }
    case 'delegateUpdateBudget':
      return decodeManagedInput(ManagedDelegationBudgetUpdate, input).origin;
    case 'delegateRead':
      return decodeManagedInput(ManagedDelegationRead, input).origin;
    case 'delegateLoseWorkerLease':
      return decodeManagedInput(ManagedDelegationLeaseLoss, input).origin;
    case 'delegateSend':
      return decodeManagedInput(ManagedDelegationSend, input).origin;
    case 'delegateCallDiagnostic':
    case 'delegateStop':
    case 'delegateDelete':
      return decodeManagedInput(ManagedDelegationOrigin, input);
    default:
      return null;
  }
}

const terminatingDelegations: ReadonlySet<string> = new Set(['delegateDelete', 'delegateStop']);

const creatableDelegations: ReadonlySet<string> = new Set([
  'delegateOpen',
  'delegateStop',
  'delegateDelete',
  'delegateLoseWorkerLease',
]);

async function managedSessionRoute(scope: ManagedAgentScope, method: string, input: unknown): Promise<SessionRoute> {
  const origin = delegatedOrigin(scope, method, input);
  const isWrite = managedWriteOperations.has(method);

  if (origin !== null) {
    validateScope(scope, origin);

    const route: SessionRoute = {
      id: origin.threadId,
      publicId: origin.sessionId,
      isStream: method === 'delegatePreviews',
      origin: await fingerprint(origin),
      canCreate: creatableDelegations.has(method),
      isWrite,
    };

    if (terminatingDelegations.has(method)) {
      return { ...route, terminal: { receipt: null, result: true } };
    }

    if (method === 'delegateLoseWorkerLease') {
      return { ...route, terminal: { receipt: null, result: 0 } };
    }

    return route;
  }

  const { sessionId } = decodeManagedInput(ManagedSessionReference, input);

  if (method === 'open') {
    decodeManagedInput(ManagedSessionOpen, input);
  }

  const result = {
    id: sessionId,
    publicId: sessionId,
    origin: null,
    canCreate: method === 'open',
    isStream: method === 'stream',
    isWrite,
  };

  if (method !== 'mutateSession') {
    return result;
  }

  return await mutationRoute({ result, mutation: decodeManagedInput(ManagedSessionMutation, input) });
}

type MutationRouteInput = { readonly result: SessionRoute; readonly mutation: ManagedSessionMutation };

async function mutationRoute({ result, mutation }: MutationRouteInput): Promise<SessionRoute> {
  if (mutation.kind === 'cancel-held') {
    return { ...result, isWrite: false, cancellation: mutation };
  }

  if (mutation.kind !== 'delete') {
    return result;
  }

  return {
    ...result,
    terminal: { receipt: await fingerprint(mutation), result: { id: result.id, type: 'session_deleted' } },
  };
}
