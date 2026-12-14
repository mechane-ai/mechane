import {
  HttpMethod,
  ManagedAgentId,
  ManagedSessionId,
  RecordId,
  RoutineId,
  RoutineOccurrenceId,
  SHA256_DIGEST_PATTERN,
  SHA256_PATTERN,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { Effect, Schema } from 'effect';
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

/** The default duration of a session wake grant in days. */
export const EXO_WAKE_SHORT_GRANT_DAYS = 90;
/** The duration an owner can choose for a long-running integration. */
export const EXO_WAKE_LONG_GRANT_DAYS = 1095;
/** The grant lifetimes an owner may approve for an exo wake request. */
export const ExoWakeGrantDays = Schema.Literals([EXO_WAKE_SHORT_GRANT_DAYS, EXO_WAKE_LONG_GRANT_DAYS]);
export type ExoWakeGrantDays = typeof ExoWakeGrantDays.Type;
const ShortGrantDefault = Effect.succeed<ExoWakeGrantDays>(EXO_WAKE_SHORT_GRANT_DAYS);
const GrantDaysWithDefault = ExoWakeGrantDays.pipe(Schema.withDecodingDefaultKey(ShortGrantDefault));
const OptionalGrantDays = Schema.optionalKey(ExoWakeGrantDays);

const grantFields = { grantId: RoutineRecordId, expiresAt: WireTime, grantDays: GrantDaysWithDefault } as const;
const grant = wireStruct({ fields: grantFields });
const commandDigest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));
const renewal = { renewGrantId: Schema.optionalKey(RoutineId) } as const;

const grants = Schema.Array(grant);
const WakeStatus = { Pending: 'pending', Admitted: 'admitted' } as const;
const wakeReceipt = { occurrenceId: OccurrenceRecordId, grantId: RoutineRecordId } as const;
const AdmissionId = RecordId.pipe(Schema.brand('WakeAdmissionId'));
const WakeEventId = Schema.NonEmptyString.pipe(Schema.brand('WakeEventId'));
const pending = wireStruct({ fields: { ...wakeReceipt, status: Schema.Literal(WakeStatus.Pending) } });
const admitted = wireStruct({
  fields: {
    ...wakeReceipt,
    status: Schema.Literal(WakeStatus.Admitted),
    admissionId: AdmissionId,
    eventId: Schema.optionalKey(WakeEventId),
  },
});

const requestParams = wireStruct({
  fields: { workspaceId: WorkspaceId, sessionId: ManagedSessionId, requestId: RoutineId },
});

const TOKEN_HASH_PATTERN = Schema.isPattern(SHA256_PATTERN);
const tokenHash = Schema.String.check(TOKEN_HASH_PATTERN);

const requestFields = {
  renewGrantId: Schema.optionalKey(RoutineRecordId),
  requestId: RoutineRecordId,
  agentId: ManagedAgentId,
  expiresAt: WireTime,
  grantDays: GrantDaysWithDefault,
} as const;

/** Whether an owner's request to authorize one session wake is still awaiting browser approval. */
export const ExoWakeRequestStatus = {
  Pending: 'pending',
  Approved: 'approved',
  Denied: 'denied',
  Expired: 'expired',
} as const;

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
    body: wireStruct({ fields: { grantDays: OptionalGrantDays } }),
    output: wireStruct({
      fields: {
        grantId: RoutineRecordId,
        credential: Schema.NonEmptyString,
        expiresAt: WireTime,
        grantDays: GrantDaysWithDefault,
      },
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
    body: wireStruct({ fields: { ...renewal, tokenHash, grantDays: OptionalGrantDays } }),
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
    body: wireStruct({ fields: { ...renewal, grantDays: OptionalGrantDays } }),
    output: requestReceipt,
  },
  inspectExoWake: {
    ...declaration,
    method: HttpMethod.Get,
    access: Access.ExoWake,
    body: NoFields,
    output: wireStruct({ fields: { ...grantFields, commandDigest: Schema.OptionFromNullOr(commandDigest) } }),
  },
  sendExoWake: {
    ...declaration,
    method: HttpMethod.Post,
    access: Access.ExoWake,
    body: wireStruct({
      fields: {
        occurrenceId: RoutineOccurrenceId,
        runId: RoutineOccurrenceId,
        commandDigest: Schema.optionalKey(commandDigest),
      },
    }),
    output: Schema.Union([pending, admitted]),
  },
} as const satisfies Readonly<Record<string, Operation>>;
