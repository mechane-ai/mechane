import {
  HttpMethod,
  KeyId,
  ManagedAgentId,
  ManagedSessionId,
  RecordName,
  Sequence,
  wireStruct,
} from '@mechane/records';
import { ManagedWorkerClaim } from '@mechane/sandbox-wire';
import { Predicate, Schema } from 'effect';
import {
  RequestConflict,
  RequestInvalid,
  ServiceUnavailable,
  WorkspaceNotFound,
  WorkspaceOwnerRequired,
} from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { WorkspacePath } from './schemas.ts';

const DispatchHold = wireStruct({ fields: { allowedSessionId: Schema.OptionFromNullOr(ManagedSessionId) } });
const Hold = Schema.OptionFromNullOr(DispatchHold);
const Revision = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const recoveryScope = {
  trustedIssuer: RecordName.check(Schema.isPattern(/^https:\/\/[^\s?#@]+$/u)),
  agentIds: Schema.NonEmptyArray(ManagedAgentId).check(Schema.isUnique()),
} as const;

export const DispatchRecoveryRequest = wireStruct({ fields: { ...recoveryScope, revision: Revision } });
export type DispatchRecoveryRequest = typeof DispatchRecoveryRequest.Type;

const DispatchRecovery = wireStruct({ fields: { ...recoveryScope, since: WireTime, isPaused: Schema.Boolean } });

const LeaseId = Schema.String.check(Schema.isPattern(/^lease_[A-Za-z0-9_-]{1,128}$/u));

const heldWorkFields = {
  revision: Revision,
  workId: ManagedWorkerClaim.fields.workId,
  leaseId: Schema.OptionFromNullOr(LeaseId),
} as const;

export const HeldWorkTarget = wireStruct({ fields: { ...heldWorkFields, sessionId: ManagedSessionId } });
export type HeldWorkTarget = typeof HeldWorkTarget.Type;

const EventId = RecordName.check(Schema.isMinLength(1));

const reviewFields = {
  sequence: Sequence,
  toolUseId: EventId,
  pendingEventIds: Schema.Array(EventId).check(Schema.isUnique()),
} as const;

export const HeldWorkReview = Schema.toEncoded(Schema.Struct(reviewFields));
export type HeldWorkReview = typeof HeldWorkReview.Type;

export const HeldWorkCancellation = wireStruct({ fields: { ...HeldWorkTarget.to.fields, ...reviewFields } });
export type HeldWorkCancellation = typeof HeldWorkCancellation.Type;

export const HeldWorkCancellationChanges = Schema.toEncoded(
  Schema.Struct({ ...heldWorkFields, ...reviewFields, credentialId: KeyId }),
);

export type HeldWorkCancellationChanges = typeof HeldWorkCancellationChanges.Type;

type SessionMutationIntentInput = { readonly mutation: { readonly kind: string; readonly changes?: unknown } };

// The owner can retrieve a cancellation receipt after rotating the key that authorized the write.
export function sessionMutationIntent({ mutation }: SessionMutationIntentInput): Readonly<Record<string, unknown>> {
  if (mutation.kind !== 'cancel-held' || !Predicate.isObject(mutation.changes)) {
    return mutation;
  }

  const { credentialId: _credentialId, ...changes } = mutation.changes;

  return { ...mutation, changes };
}

/** Emergency holds need no prior read. The owner must name the current revision to admit work. */
export const WorkspaceDispatchChange = Schema.Struct({ hold: Hold, revision: Schema.optionalKey(Revision) });
export type WorkspaceDispatchChange = typeof WorkspaceDispatchChange.Type;

/** Recovery always retains a full hold for dispatchers that cannot verify the fresh session boundary. */
export const WorkspaceDispatch = Schema.Struct({
  hold: Hold,
  revision: Revision,
  recovery: Schema.OptionFromNullOr(DispatchRecovery),
});
export type WorkspaceDispatch = typeof WorkspaceDispatch.Type;

const dispatch = {
  path: '/api/v1/workspaces/:workspace_id/dispatch',
  access: Access.Owner,
  params: WorkspacePath,
  query: NoFields,
  output: WorkspaceDispatch,
  errors: [RequestConflict, RequestInvalid, ServiceUnavailable, WorkspaceNotFound, WorkspaceOwnerRequired],
} as const;

export const showWorkspaceDispatch = {
  ...dispatch,
  method: HttpMethod.Get,
  body: NoFields,
} as const satisfies Operation;

export const setWorkspaceDispatch = {
  ...dispatch,
  method: HttpMethod.Put,
  body: WorkspaceDispatchChange,
} as const satisfies Operation;

export const recoverWorkspaceDispatch = {
  ...dispatch,
  method: HttpMethod.Post,
  path: '/api/v1/workspaces/:workspace_id/dispatch/recovery',
  body: DispatchRecoveryRequest,
} as const satisfies Operation;

export const inspectHeldWork = {
  ...dispatch,
  method: HttpMethod.Post,
  path: '/api/v1/workspaces/:workspace_id/dispatch/recovery/inspect-held',
  body: HeldWorkTarget,
  output: HeldWorkCancellation,
} as const satisfies Operation;

export const cancelHeldWork = {
  ...inspectHeldWork,
  path: '/api/v1/workspaces/:workspace_id/dispatch/recovery/cancel-held',
  body: HeldWorkCancellation,
} as const satisfies Operation;

export const finishWorkspaceDispatchRecovery = {
  ...dispatch,
  method: HttpMethod.Post,
  path: '/api/v1/workspaces/:workspace_id/dispatch/recovery/finish',
  body: Schema.Struct({ revision: Revision }),
} as const satisfies Operation;
