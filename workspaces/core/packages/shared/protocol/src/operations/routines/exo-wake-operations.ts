import {
  HttpMethod,
  ManagedSessionId,
  RoutineId,
  RoutineOccurrenceId,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { Schema } from 'effect';
import { KeyUnrecognized, RequestConflict, RequestInvalid, ServiceUnavailable } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { OccurrenceRecordId, RoutineRecordId } from './schemas.ts';

const path = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake';
const credentialPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/credentials';
const revokePath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/credentials/:grant_id';
const params = wireStruct({ fields: { workspaceId: WorkspaceId, sessionId: ManagedSessionId } });

const declaration = {
  path,
  params,
  query: NoFields,
  errors: [KeyUnrecognized, RequestConflict, RequestInvalid, ServiceUnavailable],
} as const;

const grant = wireStruct({ fields: { grantId: RoutineRecordId, expiresAt: WireTime } });
const grants = Schema.Array(grant);
const WakeStatus = { Pending: 'pending', Admitted: 'admitted' } as const;
const status = Schema.Enum(WakeStatus);

export const EXO_WAKE_OPERATIONS = {
  listExoWakes: {
    ...declaration,
    path: credentialPath,
    method: HttpMethod.Get,
    access: Access.Owner,
    body: NoFields,
    output: wireStruct({ fields: { items: grants } }),
  },
  issueExoWake: {
    ...declaration,
    path: credentialPath,
    method: HttpMethod.Post,
    access: Access.Owner,
    body: NoFields,
    output: wireStruct({
      fields: { grantId: RoutineRecordId, credential: Schema.NonEmptyString, expiresAt: WireTime },
    }),
  },
  revokeExoWake: {
    ...declaration,
    path: revokePath,
    method: HttpMethod.Delete,
    access: Access.Owner,
    params: wireStruct({ fields: { workspaceId: WorkspaceId, sessionId: ManagedSessionId, grantId: RoutineId } }),
    body: NoFields,
    output: wireStruct({ fields: { isRevoked: Schema.Boolean } }),
  },
  sendExoWake: {
    ...declaration,
    method: HttpMethod.Post,
    access: Access.ExoWake,
    body: wireStruct({ fields: { occurrenceId: RoutineOccurrenceId, runId: RoutineOccurrenceId } }),
    output: wireStruct({ fields: { occurrenceId: OccurrenceRecordId, status } }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
