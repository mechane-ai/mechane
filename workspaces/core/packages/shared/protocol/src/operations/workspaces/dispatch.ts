import { HttpMethod, ManagedSessionId, wireStruct } from '@mechane/records';
import { Schema } from 'effect';
import { RequestInvalid, ServiceUnavailable, WorkspaceNotFound, WorkspaceOwnerRequired } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WorkspacePath } from './schemas.ts';

const DispatchHold = wireStruct({ fields: { allowedSessionId: Schema.OptionFromNullOr(ManagedSessionId) } });

/** An absent hold opens dispatch. A hold without an exception blocks every installed session. */
export const WorkspaceDispatch = Schema.Struct({ hold: Schema.OptionFromNullOr(DispatchHold) });
export type WorkspaceDispatch = typeof WorkspaceDispatch.Type;

const dispatch = {
  path: '/api/v1/workspaces/:workspace_id/dispatch',
  access: Access.Owner,
  params: WorkspacePath,
  query: NoFields,
  output: WorkspaceDispatch,
  errors: [RequestInvalid, ServiceUnavailable, WorkspaceNotFound, WorkspaceOwnerRequired],
} as const;

export const showWorkspaceDispatch = {
  ...dispatch,
  method: HttpMethod.Get,
  body: NoFields,
} as const satisfies Operation;

export const setWorkspaceDispatch = {
  ...dispatch,
  method: HttpMethod.Put,
  body: WorkspaceDispatch,
} as const satisfies Operation;
