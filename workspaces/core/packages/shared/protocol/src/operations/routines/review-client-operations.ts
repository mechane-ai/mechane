import {
  HttpMethod,
  ManagedAgentId,
  ManagedSessionId,
  renamedWireStruct,
  RoutineId,
  SHA256_PATTERN,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { Schema } from 'effect';
import {
  KeyUnrecognized,
  RateLimited,
  RequestConflict,
  RequestInvalid,
  ServiceUnavailable,
} from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { REVIEW_CLIENT_TOKEN_PATTERN } from '../auth/constants.ts';
import { UserCode } from '../auth/schemas.ts';
import { ExoWakeGrantDays, ExoWakeRequestStatus } from './exo-wake-operations.ts';
import { RoutineRecordId } from './schemas.ts';

/** The lifetime of an owner-approved, session-scoped chat review pairing. */
export const REVIEW_CLIENT_PAIR_DAYS = 1095;

const PAIRS_PATH = '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/pair';
const PAIR_PATH = '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/pair/:pair_id';
const REQUEST_PATH = '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/requests/:request_id';
const scope = { workspaceId: WorkspaceId, sessionId: ManagedSessionId } as const;
const sessionParams = wireStruct({ fields: scope });
const pairParams = wireStruct({ fields: { ...scope, pairId: RoutineId } });
const requestParams = wireStruct({ fields: { ...scope, requestId: RoutineId } });
const HANDLE_PATTERN = Schema.isPattern(SHA256_PATTERN);
const reviewHandle = Schema.String.check(HANDLE_PATTERN);
const credential = Schema.RedactedFromValue(Schema.String.check(Schema.isPattern(REVIEW_CLIENT_TOKEN_PATTERN)));

/** Whether an owner is still pairing this chat host or can use its review credential. */
export const ReviewClientPairStatus = {
  Pending: 'pending',
  Paired: 'paired',
  Expired: 'expired',
  Revoked: 'revoked',
} as const;

/** The owner’s terminal choices for an exact wake request relayed by a paired client. */
export const ReviewClientDecision = { Approve: 'approve', Deny: 'deny' } as const;
const pairStatus = Schema.Enum(ReviewClientPairStatus);
const pollStatus = Schema.Literals([ReviewClientPairStatus.Pending, ReviewClientPairStatus.Paired]);
const decision = Schema.Enum(ReviewClientDecision);
const optionalUserCode = Schema.optionalKey(UserCode);
const optionalCredential = Schema.optionalKey(credential);
const optionalExpiry = Schema.optionalKey(WireTime);
const listedPair = wireStruct({ fields: { pairId: RoutineRecordId, expiresAt: WireTime } });
const listedPairs = Schema.Array(listedPair);

const receipt = {
  renewGrantId: Schema.optionalKey(RoutineRecordId),
  requestId: RoutineRecordId,
  agentId: ManagedAgentId,
  grantDays: ExoWakeGrantDays,
  expiresAt: WireTime,
  status: Schema.Enum(ExoWakeRequestStatus),
} as const;

const declaration = {
  query: NoFields,
  errors: [KeyUnrecognized, RateLimited, RequestInvalid, RequestConflict, ServiceUnavailable],
} as const;

export const REVIEW_CLIENT_OPERATIONS = {
  startReviewClientPair: {
    ...declaration,
    path: PAIRS_PATH,
    method: HttpMethod.Post,
    access: Access.Owner,
    params: sessionParams,
    body: NoFields,
    output: wireStruct({
      fields: {
        pairId: RoutineRecordId,
        agentId: ManagedAgentId,
        userCode: UserCode,
        deviceCode: credential,
        expiresAt: WireTime,
      },
    }),
  },
  listReviewClientPairs: {
    ...declaration,
    path: PAIRS_PATH,
    method: HttpMethod.Get,
    access: Access.Owner,
    params: sessionParams,
    body: NoFields,
    output: wireStruct({ fields: { items: listedPairs } }),
  },
  getReviewClientPair: {
    ...declaration,
    path: PAIR_PATH,
    method: HttpMethod.Get,
    access: Access.Owner,
    params: pairParams,
    body: NoFields,
    output: wireStruct({
      fields: { status: pairStatus, userCode: optionalUserCode, agentId: ManagedAgentId, expiresAt: WireTime },
    }),
  },
  approveReviewClientPair: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/pair/:pair_id/approve',
    method: HttpMethod.Post,
    access: Access.Owner,
    params: pairParams,
    body: wireStruct({ fields: { userCode: UserCode } }),
    output: renamedWireStruct({ fields: { isPaired: Schema.Boolean }, renames: { isPaired: 'paired' } }),
  },
  revokeReviewClientPair: {
    ...declaration,
    path: PAIR_PATH,
    method: HttpMethod.Delete,
    access: Access.Owner,
    params: pairParams,
    body: NoFields,
    output: renamedWireStruct({ fields: { isRevoked: Schema.Boolean }, renames: { isRevoked: 'revoked' } }),
  },
  pollReviewClientPair: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/pair/:pair_id/poll',
    method: HttpMethod.Post,
    access: Access.Public,
    params: pairParams,
    body: wireStruct({ fields: { deviceCode: credential } }),
    output: wireStruct({ fields: { status: pollStatus, credential: optionalCredential, expiresAt: optionalExpiry } }),
  },
  getReviewClientRequest: {
    ...declaration,
    path: REQUEST_PATH,
    method: HttpMethod.Get,
    access: Access.ReviewClient,
    params: requestParams,
    body: NoFields,
    output: wireStruct({ fields: { ...receipt, reviewHandle } }),
  },
  decideReviewClientRequest: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/review-client/requests/:request_id/decision',
    method: HttpMethod.Post,
    access: Access.ReviewClient,
    params: requestParams,
    body: wireStruct({ fields: { reviewHandle, decision } }),
    output: wireStruct({ fields: receipt }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
