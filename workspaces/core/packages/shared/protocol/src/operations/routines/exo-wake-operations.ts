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
import {
  ExoRunUnavailable,
  KeyUnrecognized,
  ProgramNotFound,
  RequestConflict,
  RequestInvalid,
  ServiceUnavailable,
} from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { ProgramInput, ProgramName, ProgramOutput, ProgramRevisionId, ProgramRunId } from '../programs/schemas.ts';
import { OccurrenceRecordId, RoutineRecordId } from './schemas.ts';

const path = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake';
const credentialPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/credentials';
const revokePath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/credentials/:grant_id';
const requestsPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests';
const requestPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests/:request_id';
const approvePath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/requests/:request_id/approve';
const runPath = '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-runs';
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

const grantParams = wireStruct({
  fields: { workspaceId: WorkspaceId, sessionId: ManagedSessionId, grantId: RoutineId },
});
export const ExoPairPurpose = { Program: 'program', Sealed: 'sealed' } as const;
export type ExoPairPurpose = (typeof ExoPairPurpose)[keyof typeof ExoPairPurpose];

const grantFields = {
  purpose: Schema.optionalKey(Schema.Enum(ExoPairPurpose)),
  program: Schema.optionalKey(ProgramName),
  grantId: RoutineRecordId,
  expiresAt: WireTime,
  grantDays: GrantDaysWithDefault,
  hasSealedRuns: Schema.Boolean,
} as const;
const revocation = wireStruct({ fields: { isRevoked: Schema.Boolean } });
const sealedAccess = wireStruct({ fields: { isEnabled: Schema.Boolean } });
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

const EXO_RUN_ID_MAX_CHARS = 128;
const EXO_RUN_TEXT_MAX_CHARS = 4000;
const EXO_RUN_MODEL_MAX_CHARS = 256;
const EXO_RUN_URL_MAX_CHARS = 2048;
const EXO_RUN_BUDGET_MAX_CENTS = 50;

/** The two exo run tiers. Each tier has its own agent, vault and on-demand deployment per workspace. */
export const ExoRunTiers = { Fast: 'fast', Deep: 'deep' } as const;
export const ExoRunTier = Schema.Enum(ExoRunTiers);
export type ExoRunTier = typeof ExoRunTier.Type;

/** An exo run credential. It reaches only the sealed vault credential for the exo MCP server. */
const EXO_RUN_BEARER_PATTERN = /^exo_run_[A-Za-z0-9_-]{43}$/u;

const ExoRunId = Schema.String.check(Schema.isBetweenLength(1, EXO_RUN_ID_MAX_CHARS));
const exoRunKey = { occurrenceId: ExoRunId, runId: ExoRunId } as const;
const ExoRunText = Schema.String.check(Schema.isBetweenLength(1, EXO_RUN_TEXT_MAX_CHARS));
const exoRunAgent = wireStruct({
  fields: { model: Schema.String.check(Schema.isBetweenLength(1, EXO_RUN_MODEL_MAX_CHARS)), system: ExoRunText },
});
const exoRunMcp = wireStruct({
  fields: {
    url: Schema.String.check(Schema.isBetweenLength(1, EXO_RUN_URL_MAX_CHARS)),
    bearer: Schema.String.check(Schema.isPattern(EXO_RUN_BEARER_PATTERN)),
  },
});
const sealedDigest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));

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
    params: grantParams,
    body: NoFields,
    output: revocation,
  },
  retireExoPairing: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/retire',
    method: HttpMethod.Post,
    access: Access.ExoWake,
    body: wireStruct({ fields: { grantId: RoutineId } }),
    output: revocation,
  },
  configureExoRuns: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/credentials/:grant_id/sealed-runs',
    method: HttpMethod.Post,
    access: Access.Owner,
    params: grantParams,
    body: sealedAccess,
    output: sealedAccess,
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
  invokeExoProgram: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-programs',
    method: HttpMethod.Post,
    access: Access.ExoWake,
    errors: [...declaration.errors, ProgramNotFound],
    body: wireStruct({ fields: { runId: ProgramRunId, name: ProgramName, input: ProgramInput } }),
    output: wireStruct({
      fields: { runId: ProgramRunId, name: ProgramName, revision: ProgramRevisionId, output: ProgramOutput },
    }),
  },
  cancelExoRun: {
    ...declaration,
    path: '/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-runs/cancel',
    method: HttpMethod.Post,
    access: Access.ExoWake,
    body: wireStruct({ fields: exoRunKey }),
    output: wireStruct({ fields: { isCancelled: Schema.Boolean } }),
  },
  startExoRun: {
    ...declaration,
    path: runPath,
    method: HttpMethod.Post,
    access: Access.ExoWake,
    errors: [...declaration.errors, ExoRunUnavailable],
    body: wireStruct({
      fields: {
        ...exoRunKey,
        deadline: Schema.optionalKey(WireTime),
        tier: ExoRunTier,
        agent: exoRunAgent,
        mcp: exoRunMcp,
        budgetCents: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: EXO_RUN_BUDGET_MAX_CENTS })),
        prompt: ExoRunText,
      },
    }),
    output: wireStruct({
      fields: {
        sessionId: ManagedSessionId,
        deploymentId: Schema.NonEmptyString,
        deploymentRunId: Schema.NonEmptyString,
        sealedDigest,
        replayed: Schema.Boolean,
      },
    }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
