import {
  ManagedAgentId,
  ManagedSessionId,
  RecordId,
  RecordText,
  RoutineId,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { Schema } from 'effect';
import { WireTime } from '../../schemas.ts';
import { OccurrenceRecordId, RoutineRecordId } from '../routines/schemas.ts';
import {
  AutomationStatus,
  AutomationType,
  ReceiptStatus,
  RunTrigger,
  SessionMode,
  SharingClient,
  SharingGrantDays,
} from './constants.ts';

const SELECTION_MAX_ITEMS = 100;
const NullableTime = Schema.OptionFromNullOr(WireTime);
const NullableIntervalMinutes = Schema.OptionFromNullOr(Schema.Int);
export const SharingGrantId = RecordId.pipe(Schema.brand('SharingGrantId'));
export type SharingGrantId = typeof SharingGrantId.Type;
export const SharedResourceId = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,160}$/u));
export type SharedResourceId = typeof SharedResourceId.Type;
export const ConsentRequestId = Schema.String.check(Schema.isPattern(/^mqr_[A-Za-z0-9_-]{43}$/u));
export type ConsentRequestId = typeof ConsentRequestId.Type;
const AuthorizationCode = Schema.String.check(Schema.isPattern(/^mqc_[A-Za-z0-9_-]{43}$/u));
const Credential = Schema.String.check(Schema.isPattern(/^mqg_[A-Za-z0-9_-]{43}$/u));
const State = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{32,128}$/u));
const Challenge = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{43}$/u));
const Verifier = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9._~-]{43,128}$/u));
export const AutomationKind = Schema.Enum(AutomationType);
export type AutomationKind = typeof AutomationKind.Type;

const destination = {
  clientId: Schema.Literal(SharingClient.Id),
  redirectUri: Schema.NonEmptyString,
  exoWorkspaceId: SharedResourceId,
} as const;

const resources = {
  agentId: ManagedAgentId,
  routineIds: Schema.Array(RoutineId).check(Schema.isMaxLength(SELECTION_MAX_ITEMS)),
  deploymentIds: Schema.Array(SharedResourceId).check(Schema.isMaxLength(SELECTION_MAX_ITEMS)),
} as const;

export const SharingRequest = wireStruct({
  fields: {
    ...destination,
    state: State,
    codeChallenge: Challenge,
    codeChallengeMethod: Schema.Literal(SharingClient.ChallengeMethod),
  },
});

export const SharingPreview = wireStruct({ fields: { ...destination, expiresAt: WireTime } });

/** The workspace owner may authorize a grant for up to 1,095 days. */
export const SharingDurationDays = Schema.Int.check(
  Schema.isGreaterThanOrEqualTo(1),
  Schema.isLessThanOrEqualTo(SharingGrantDays.Maximum),
);

export type SharingDurationDays = typeof SharingDurationDays.Type;

export const SharingSelection = wireStruct({
  fields: { requestId: ConsentRequestId, ...resources, durationDays: Schema.optionalKey(SharingDurationDays) },
});

export const CodeExchange = wireStruct({
  fields: {
    ...destination,
    code: AuthorizationCode,
    codeVerifier: Verifier,
    grantType: Schema.Literal(SharingClient.GrantType),
  },
});

export const SharingToken = wireStruct({
  fields: {
    accessToken: Credential,
    tokenType: Schema.Literal(SharingClient.TokenType),
    expiresIn: Schema.Int,
    grantId: SharingGrantId,
  },
});

export const SharedAgent = wireStruct({
  fields: {
    agentId: ManagedAgentId,
    name: RecordText,
    workspaceId: WorkspaceId,
    grantId: SharingGrantId,
    expiresAt: WireTime,
  },
});

const SharedAutomation = wireStruct({
  fields: {
    kind: AutomationKind,
    id: SharedResourceId,
    name: RecordText,
    status: Schema.Enum(AutomationStatus),
    sessionMode: Schema.Enum(SessionMode),
    intervalMinutes: NullableIntervalMinutes,
    cronExpression: Schema.OptionFromNullOr(RecordText),
    timezone: Schema.OptionFromNullOr(RecordText),
    nextDueAt: NullableTime,
    lastRunAt: NullableTime,
  },
});

const SharedRun = wireStruct({
  fields: {
    id: SharedResourceId,
    trigger: Schema.Enum(RunTrigger),
    status: Schema.Enum(ReceiptStatus),
    occurrenceId: Schema.OptionFromNullOr(OccurrenceRecordId),
    sessionId: Schema.OptionFromNullOr(ManagedSessionId),
    scheduledAt: NullableTime,
    createdAt: NullableTime,
  },
});

const SharingGrant = wireStruct({
  fields: {
    grantId: SharingGrantId,
    ...resources,
    routineIds: Schema.Array(RoutineRecordId),
    clientId: destination.clientId,
    exoWorkspaceId: destination.exoWorkspaceId,
    createdAt: WireTime,
    expiresAt: WireTime,
  },
});

export const SharedAutomations = Schema.Struct({ items: Schema.Array(SharedAutomation) });
export type SharedAutomations = typeof SharedAutomations.Type;
export const SharedRuns = Schema.Struct({ items: Schema.Array(SharedRun) });
export type SharedRuns = typeof SharedRuns.Type;
export const SharingGrants = Schema.Struct({ items: Schema.Array(SharingGrant) });
export type SharingGrants = typeof SharingGrants.Type;
export const Revocation = wireStruct({ fields: { isRevoked: Schema.Boolean } });
