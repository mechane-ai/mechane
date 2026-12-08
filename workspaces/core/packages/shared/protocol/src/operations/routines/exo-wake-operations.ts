import {
  HttpMethod,
  ManagedAgentId,
  ManagedSessionId,
  RoutineId,
  RoutineOccurrenceId,
  SHA256_PATTERN,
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
const requestsPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests';
const requestPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests/:request_id';
const approvePath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests/:request_id/approve';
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

const requestParams = wireStruct({
  fields: { workspaceId: WorkspaceId, sessionId: ManagedSessionId, requestId: RoutineId },
});

const TOKEN_HASH_PATTERN = Schema.isPattern(SHA256_PATTERN);
const tokenHash = Schema.String.check(TOKEN_HASH_PATTERN);
const requestFields = { requestId: RoutineRecordId, agentId: ManagedAgentId, expiresAt: WireTime } as const;
/** Whether an owner's request to authorize one session wake is still awaiting browser approval. */
export const ExoWakeRequestStatus = { Pending: 'pending', Approved: 'approved', Expired: 'expired' } as const;
const requestStatus = Schema.Enum(ExoWakeRequestStatus);
const requestReceipt = wireStruct({ fields: { ...requestFields, status: requestStatus } });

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
  requestExoWake: {
    ...declaration,
    path: requestsPath,
    method: HttpMethod.Post,
    access: Access.Owner,
    body: wireStruct({ fields: { tokenHash } }),
    output: wireStruct({ fields: requestFields }),
  },
  getExoWakeRequest: {
    ...declaration,
    path: requestPath,
    params: requestParams,
    method: HttpMethod.Get,
    access: Access.Owner,
    body: NoFields,
    output: requestReceipt,
  },
  approveExoWakeRequest: {
    ...declaration,
    path: approvePath,
    params: requestParams,
    method: HttpMethod.Post,
    access: Access.Owner,
    body: NoFields,
    output: requestReceipt,
  },
  sendExoWake: {
    ...declaration,
    method: HttpMethod.Post,
    access: Access.ExoWake,
    body: wireStruct({ fields: { occurrenceId: RoutineOccurrenceId, runId: RoutineOccurrenceId } }),
    output: wireStruct({ fields: { occurrenceId: OccurrenceRecordId, status } }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
