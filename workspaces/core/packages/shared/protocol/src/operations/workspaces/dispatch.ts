import { HttpMethod, ManagedAgentId, ManagedSessionId, RecordName, wireStruct } from '@mechane/records';
import { Schema } from 'effect';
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

export const finishWorkspaceDispatchRecovery = {
  ...dispatch,
  method: HttpMethod.Post,
  path: '/api/v1/workspaces/:workspace_id/dispatch/recovery/finish',
  body: Schema.Struct({ revision: Revision }),
} as const satisfies Operation;
