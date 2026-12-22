import { HttpMethod, ManagedAgentId, ManagedSessionId, RoutineId, wireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import {
  ProgramNotFound,
  RequestConflict,
  RequestInvalid,
  ServiceUnavailable,
  WorkspaceNotFound,
  WorkspaceOwnerRequired,
} from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import {
  Program,
  ProgramAccess,
  ProgramDetail,
  ProgramInput,
  ProgramList,
  ProgramName,
  ProgramOutput,
  ProgramPermission,
  ProgramRevision,
  ProgramRevisionId,
  ProgramRun,
  ProgramRunList,
  ProgramSource,
} from './schemas.ts';

const scope = { workspaceId: WorkspaceId, agentId: ManagedAgentId } as const;
const target = {
  access: Access.Owner,
  path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name',
  method: HttpMethod.Post,
  params: wireStruct({ fields: { ...scope, name: ProgramName } }),
  query: NoFields,
  body: NoFields,
  output: Program,
  errors: [
    ProgramNotFound,
    RequestConflict,
    RequestInvalid,
    ServiceUnavailable,
    WorkspaceNotFound,
    WorkspaceOwnerRequired,
  ],
} as const;

export const PROGRAM_OPERATIONS = {
  listPrograms: {
    ...target,
    method: HttpMethod.Get,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs',
    params: wireStruct({ fields: scope }),
    output: ProgramList,
  },
  showProgram: {
    ...target,
    method: HttpMethod.Get,
    query: wireStruct({ fields: { revision: Schema.optionalKey(ProgramRevisionId) } }),
    output: ProgramDetail,
  },
  getProgramAccess: {
    ...target,
    method: HttpMethod.Get,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/access',
    output: ProgramAccess,
  },
  configureProgramAuthor: {
    ...target,
    method: HttpMethod.Put,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/author',
    body: wireStruct({
      fields: { sessionId: ManagedSessionId, isEnabled: Schema.Boolean, canActivate: Schema.Boolean },
    }),
    output: ProgramPermission,
  },
  configureProgramExecution: {
    ...target,
    method: HttpMethod.Put,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/execution',
    body: wireStruct({ fields: { grantId: RoutineId, isEnabled: Schema.Boolean } }),
    output: ProgramPermission,
  },
  saveProgram: {
    ...target,
    method: HttpMethod.Put,
    body: wireStruct({ fields: { source: ProgramSource, parentRevision: ProgramRevision.to.fields.parentRevision } }),
  },
  testProgram: {
    ...target,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/test',
    body: wireStruct({ fields: { revision: ProgramRevisionId, input: ProgramInput, expectedOutput: ProgramOutput } }),
    output: ProgramRun,
  },
  activateProgram: {
    ...target,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/activate',
    body: wireStruct({ fields: { revision: ProgramRevisionId } }),
  },
  disableProgram: { ...target, path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/disable' },
  listProgramRuns: {
    ...target,
    method: HttpMethod.Get,
    path: '/api/v1/workspaces/:workspace_id/agents/:agent_id/programs/:name/runs',
    output: ProgramRunList,
  },
} as const satisfies Readonly<Record<string, Operation>>;
