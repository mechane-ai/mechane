import {
  HttpMethod,
  ManagedAgentId,
  ManagedSessionId,
  RoutineId,
  RoutineOccurrenceId,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { Schema } from 'effect';
import { RequestConflict, RequestInvalid, ServiceUnavailable, WorkspaceNotFound } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WorkspacePath } from '../workspaces/schemas.ts';
import { Routine, RoutineInstructions, RoutineInterval, RoutineList, RoutineName } from './schemas.ts';

const path = '/api/v1/workspaces/:workspace_id/routines';
const targetPath = '/api/v1/workspaces/:workspace_id/routines/:routine_id';
const OptionalAgentId = Schema.optionalKey(ManagedAgentId);
const OptionalCursor = Schema.optionalKey(RoutineId);

const collection = {
  path,
  access: Access.Member,
  params: WorkspacePath,
  query: NoFields,
  body: NoFields,
  output: Routine,
  errors: [RequestConflict, RequestInvalid, ServiceUnavailable, WorkspaceNotFound],
} as const;

const target = {
  ...collection,
  path: targetPath,
  params: wireStruct({ fields: { workspaceId: WorkspaceId, routineId: RoutineId } }),
} as const;

export const ROUTINE_OPERATIONS = {
  listRoutines: {
    ...collection,
    method: HttpMethod.Get,
    query: wireStruct({ fields: { agentId: OptionalAgentId, afterId: OptionalCursor } }),
    output: RoutineList,
  },
  createRoutine: {
    ...collection,
    method: HttpMethod.Post,
    body: wireStruct({
      fields: {
        routineId: RoutineId,
        sessionId: ManagedSessionId,
        name: RoutineName,
        instructions: RoutineInstructions,
        intervalMinutes: RoutineInterval,
      },
    }),
  },
  showRoutine: { ...target, method: HttpMethod.Get },
  pauseRoutine: {
    ...target,
    method: HttpMethod.Post,
    path: '/api/v1/workspaces/:workspace_id/routines/:routine_id/pause',
  },
  resumeRoutine: {
    ...target,
    method: HttpMethod.Post,
    path: '/api/v1/workspaces/:workspace_id/routines/:routine_id/resume',
  },
  runRoutine: {
    ...target,
    method: HttpMethod.Post,
    path: '/api/v1/workspaces/:workspace_id/routines/:routine_id/run',
    body: wireStruct({ fields: { occurrenceId: RoutineOccurrenceId } }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
