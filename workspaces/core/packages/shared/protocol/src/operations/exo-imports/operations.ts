import {
  HttpMethod,
  ManagedSessionId,
  ManagedAgentId,
  WorkspaceId,
  RecordId,
  RecordText,
  SHA256_DIGEST_PATTERN,
  SHA256_PATTERN,
  wireStruct,
} from '@mechane/records';
import { Schema } from 'effect';
import { KeyUnrecognized, RequestConflict, RequestInvalid, ServiceUnavailable } from '../../errors/errors.ts';
import { Access } from '../../operation/constants.ts';
import { NoFields } from '../../operation/schemas.ts';
import type { Operation } from '../../operation/types.ts';
import { WireTime } from '../../schemas.ts';
import { ProgramName, ProgramRevisionId } from '../programs/schemas.ts';
import { EXO_WAKE_LONG_GRANT_DAYS, ExoPairPurpose } from '../routines/exo-wake-operations.ts';
import { WorkspacePath } from '../workspaces/schemas.ts';
import { ExoGarminKey, ExoGarminSettings, ExoImportSettings } from './settings.ts';

export const ExoImportTicket = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,62}_[A-Za-z0-9_-]{43}$/));

export const ExoPairingTicket = Schema.String.check(
  Schema.isPattern(/^exo_pair_[a-z0-9][a-z0-9-]{0,62}_[A-Za-z0-9_-]{43}$/u),
);

export const ExoSourceId = RecordId.pipe(Schema.brand('ExoSourceId'));
export type ExoSourceId = typeof ExoSourceId.Type;
export const ExoAgentId = RecordId.pipe(Schema.brand('ExoAgentId'));
export type ExoAgentId = typeof ExoAgentId.Type;
const digest = Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN));

export const ExoWorkId = RecordId.pipe(Schema.brand('ExoWorkId'));

// Only the authenticated exo handoff can select the assignment being replaced.
export const ExoImportTarget = Schema.Struct({
  workId: ExoWorkId,
  workspaceId: WorkspaceId,
  sessionId: ManagedSessionId,
  tokenHash: Schema.String.check(Schema.isPattern(SHA256_PATTERN)),
  commandDigest: Schema.optionalKey(digest),
  garminSchema: Schema.optionalKey(ExoGarminSettings.fields.schema),
});
export type ExoImportTarget = typeof ExoImportTarget.Type;

const item = wireStruct({
  fields: {
    sourceId: ExoSourceId,
    agentId: ExoAgentId,
    name: Schema.NonEmptyString,
    programDigest: digest,
    sourceKind: ExoImportSettings.fields.sourceKind,
    historyMonths: ExoImportSettings.fields.historyMonths,
    garmin: Schema.optionalKey(wireStruct({ fields: ExoGarminSettings.fields })),
    isInstalled: Schema.Boolean,
    isRenewal: Schema.Boolean,
    replacesWorkId: Schema.optionalKey(ExoWorkId),
  },
});

const ownerOperation = {
  access: Access.Owner,
  method: HttpMethod.Post,
  params: WorkspacePath,
  query: NoFields,
  errors: [KeyUnrecognized, RequestInvalid, RequestConflict, ServiceUnavailable],
} as const;

const pairingTarget = wireStruct({
  fields: {
    sessionId: ManagedSessionId,
    agentId: ManagedAgentId,
    agentName: Schema.NonEmptyString,
    title: RecordText,
    revision: Schema.optionalKey(ProgramRevisionId),
    digest,
  },
});

export const EXO_IMPORT_OPERATIONS = {
  reviewExoPairing: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/exo-pairings/review',
    body: wireStruct({ fields: { ticket: ExoPairingTicket } }),
    output: wireStruct({
      fields: {
        purpose: Schema.Enum(ExoPairPurpose),
        program: Schema.optionalKey(ProgramName),
        datasetId: Schema.optionalKey(Schema.NonEmptyString),
        datasetName: Schema.optionalKey(Schema.NonEmptyString),
        workspace: Schema.NonEmptyString,
        grantDays: Schema.Literal(EXO_WAKE_LONG_GRANT_DAYS),
        expiresAt: WireTime,
        targets: Schema.Array(pairingTarget),
      },
    }),
  },
  approveExoPairing: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/exo-pairings/approve',
    body: wireStruct({ fields: { ticket: ExoPairingTicket, sessionId: ManagedSessionId, digest } }),
    output: wireStruct({ fields: { isPaired: Schema.Boolean, digest } }),
  },
  reviewExoImports: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/exo-imports/review',
    body: wireStruct({ fields: { ticket: ExoImportTicket } }),
    output: wireStruct({
      fields: {
        workspace: Schema.NonEmptyString,
        digest,
        grantDays: Schema.Literal(EXO_WAKE_LONG_GRANT_DAYS),
        items: Schema.NonEmptyArray(item),
        expiresAt: WireTime,
      },
    }),
  },
  installExoImport: {
    ...ownerOperation,
    path: '/api/v1/workspaces/:workspace_id/exo-imports/install',
    body: wireStruct({
      fields: { ticket: ExoImportTicket, sourceId: ExoSourceId, digest, garminKey: Schema.optionalKey(ExoGarminKey) },
    }),
    output: wireStruct({ fields: { sourceId: ExoSourceId, isInstalled: Schema.Boolean } }),
  },
} as const satisfies Readonly<Record<string, Operation>>;
