import { HttpMethod, ManagedAgentId, PrincipalId, RoutineId, wireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import { RequestInvalid, ServiceUnavailable, WorkspaceNotFound, WorkspaceOwnerRequired } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { ExecutionAccess, ExecutionAccessChange, ExecutionAccessState } from './schemas.ts';

const COMMAND_ACCESS = {
  access: Access.Owner,
  path: '/api/operator/workspaces/:workspace_id/agents/:agent_id/command-access/:grantee_principal_id',
  params: wireStruct({
    fields: { workspaceId: WorkspaceId, agentId: ManagedAgentId, granteePrincipalId: PrincipalId },
  }),
  query: NoFields,
  output: ExecutionAccessState,
  errors: [RequestInvalid, ServiceUnavailable, WorkspaceNotFound, WorkspaceOwnerRequired],
} as const;

const WakeAccess = ExecutionAccess.check(
  Schema.makeFilter((grant) => grant.restrictedCommand?.exoWakeGrantId !== undefined, {
    expected: 'a restricted command bound to a wake grant',
  }),
);

const WakeInstallation = wireStruct({
  fields: { access: WakeAccess, replaceGrantId: Schema.OptionFromNullOr(RoutineId) },
});

/** Execution authority is configured by a current workspace owner, independently of model instructions. */
export const EXECUTION_ACCESS_OPERATIONS = {
  showManagedCommandAccess: { ...COMMAND_ACCESS, method: HttpMethod.Get, body: NoFields },
  installManagedWakeCommand: { ...COMMAND_ACCESS, method: HttpMethod.Post, body: WakeInstallation },
  configureManagedCommandAccess: { ...COMMAND_ACCESS, method: HttpMethod.Put, body: ExecutionAccessChange },
} as const satisfies Readonly<Record<string, Operation>>;
