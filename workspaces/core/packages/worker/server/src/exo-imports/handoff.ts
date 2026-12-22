import {
  bearerAuthorization,
  ExoAgentId,
  ExoImportSettings,
  ExoImportTarget,
  ExoPairPurpose,
  ProgramName,
  TokenPrefix,
  ExoSourceId,
  RequestConflict,
  ServiceUnavailable,
} from '@mechane/protocol';
import {
  BYTES_PER_KIBIBYTE,
  HttpHeader,
  HttpMethod,
  HttpStatusCode,
  ManagedSessionId,
  MediaType,
  RecordId,
  SHA256_DIGEST_PATTERN,
  SHA256_PATTERN,
} from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { createHmac } from 'node:crypto';
import { readJsonBody } from '../http/body.ts';
import type { ExoImportKeys } from '../settings/server.ts';

const HANDOFF_TIMEOUT_MS = 15_000;
const HANDOFF_MAX_BYTES = 64 * BYTES_PER_KIBIBYTE;
const SOURCE_LIMIT = 16;
const Step = {
  ReviewPairing: 'https://exo.systems/v1/mechane/pairings/review',
  PairingStatus: 'https://exo.systems/v1/mechane/pairings/status',
  CompletePairing: 'https://exo.systems/v1/mechane/pairings/complete',
  Review: 'https://exo.systems/v1/mechane/imports/review',
  Claim: 'https://exo.systems/v1/mechane/imports/claim',
  Complete: 'https://exo.systems/v1/mechane/imports/complete',
} as const;

const source = Schema.Struct({
  ...ExoImportSettings.fields,
  sourceId: ExoSourceId,
  agentId: ExoAgentId,
  label: Schema.NonEmptyString,
  isInstalled: Schema.Boolean,
  replaces: Schema.optionalKey(ExoImportTarget),
  workspaceId: Schema.NullOr(RecordId),
  sessionId: Schema.NullOr(ManagedSessionId),
  grantId: Schema.NullOr(RecordId),
  programDigest: Schema.NullOr(Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN))),
  previousTokenHash: Schema.NullOr(Schema.String.check(Schema.isPattern(SHA256_PATTERN))),
});

const ExoWorkspaceId = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,62}$/u));
const manifest = Schema.Struct({
  batchId: RecordId,
  exoWorkspaceId: ExoWorkspaceId,
  expiresAt: Schema.DateTimeUtcFromString,
  items: Schema.NonEmptyArray(source).check(Schema.isMaxLength(SOURCE_LIMIT)),
});

const claim = Schema.Struct({
  enrollmentKey: Schema.String.check(Schema.isPattern(/^exo_source_[A-Za-z0-9_-]{43}$/u)),
});
const completion = Schema.Struct({ workId: RecordId });

export type ExoSource = typeof source.Type;
export type ApprovedSource = ExoSource & { readonly programDigest: string; readonly savedKeyFingerprint?: string };
export type ExoManifest = typeof manifest.Type;
export type ImportClient = {
  readonly ticket: string;
  readonly workspaceId: string;
  readonly ownerGithubId: string;
  readonly keys: ExoImportKeys;
};

type Handoff = {
  readonly client: ImportClient | Pick<ImportClient, 'keys'>;
  readonly url: (typeof Step)[keyof typeof Step];
  readonly fields: object;
};

async function post({ client, url, fields }: Handoff): Promise<unknown> {
  const token = Redacted.value(client.keys.authorization);
  const identity = (() => {
    if (!('ticket' in client)) return {};

    const { ticket, workspaceId, ownerGithubId } = client;

    return { ticket, workspaceId, ownerGithubId };
  })();

  const headers = {
    [HttpHeader.Authorization]: bearerAuthorization({ token }),
    [HttpHeader.ContentType]: MediaType.Json,
  };

  try {
    const response = await fetch(url, {
      method: HttpMethod.Post,
      redirect: 'manual',
      signal: AbortSignal.timeout(HANDOFF_TIMEOUT_MS),
      body: JSON.stringify({ ...identity, ...fields }),
      headers,
    });

    if (response.status === HttpStatusCode.Ok && !response.redirected) {
      return await readJsonBody(response, HANDOFF_MAX_BYTES);
    }

    await response.body?.cancel();
  } catch {
    throw new ServiceUnavailable({ reason: 'Could not contact exo to confirm access' });
  }

  throw new RequestConflict({ reason: 'Review the request in exo with the same GitHub account' });
}

type Assignment = {
  readonly client: ImportClient;
  readonly sourceId: string;
  readonly sessionId: string;
  readonly grantId: string;
};

type Claim = Assignment & {
  readonly commandDigest: string | null;
  readonly programDigest: string;
  readonly credential: string;
  readonly expiresAt: string;
};

export async function readManifest(client: ImportClient) {
  const value = await post({ client, url: Step.Review, fields: {} });

  const result = Schema.decodeUnknownResult(manifest)(value);

  if (result._tag === 'Failure') {
    throw new ServiceUnavailable({ reason: 'The import manifest was invalid' });
  }

  return result.success;
}

export async function claimEnrollment({ client, ...fields }: Claim) {
  const value = await post({ client, url: Step.Claim, fields });

  if (!Schema.is(claim)(value)) {
    throw new ServiceUnavailable({ reason: 'The import enrollment response was invalid' });
  }

  return value.enrollmentKey;
}

export async function completeImport({ client, ...fields }: Assignment) {
  const value = await post({ client, url: Step.Complete, fields });

  if (!Schema.is(completion)(value)) {
    throw new ServiceUnavailable({ reason: 'The import completion response was invalid' });
  }
}

type WakeBinding = { readonly client: ImportClient; readonly binding: string };

// A retry must recover the same credential after either side loses the completion response.
export function wakeCredential({ client, binding }: WakeBinding): string {
  const signature = createHmac('sha256', Redacted.value(client.keys.wake)).update(binding).digest('base64url');

  return TokenPrefix.ExoWake + signature;
}

const DATASET_NAME_MAX_CHARS = 100;
const pairingFields = {
  id: RecordId,
  exoWorkspaceId: ExoWorkspaceId,
  expiresAt: Schema.DateTimeUtcFromString,
} as const;
const Pairing = Schema.Union([
  Schema.Struct({
    ...pairingFields,
    purpose: Schema.Literal(ExoPairPurpose.Program),
    program: ProgramName,
    datasetName: Schema.optionalKey(Schema.String.check(Schema.isBetweenLength(1, DATASET_NAME_MAX_CHARS))),
    datasetId: Schema.String.check(Schema.isPattern(/^custom:[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u)),
  }),
  Schema.Struct({ ...pairingFields, purpose: Schema.Literal(ExoPairPurpose.Sealed) }),
]);
type Pairing = typeof Pairing.Type;
const PairingReceipt = Schema.Struct({ id: RecordId });

type Completion = Omit<Assignment, 'sourceId'> & {
  readonly credential: string;
  readonly expiresAt: string;
  readonly purpose: ExoPairPurpose;
  readonly program?: string;
};

export async function readPairing(client: ImportClient): Promise<Pairing> {
  const value = await post({ client, url: Step.ReviewPairing, fields: {} });
  const result = Schema.decodeUnknownResult(Pairing, { onExcessProperty: 'error' })(value);

  if (result._tag === 'Failure') {
    throw new ServiceUnavailable({ reason: 'The exo access request was invalid' });
  }

  return result.success;
}

export async function completePairing({ client, ...fields }: Completion): Promise<void> {
  const value = await post({ client, url: Step.CompletePairing, fields });
  const result = Schema.decodeUnknownResult(PairingReceipt, { onExcessProperty: 'error' })(value);

  if (result._tag === 'Failure' || result.success.id !== fields.grantId) {
    throw new ServiceUnavailable({ reason: 'exo did not confirm the approved grant' });
  }
}

type StatusRequest = {
  readonly keys: ExoImportKeys;
  readonly exoWorkspaceId: string;
  readonly grantIds: ReadonlyArray<string>;
};
const PairingStatus = Schema.Struct({ retired: Schema.Array(RecordId), accepted: Schema.Array(RecordId) });

export async function pairingStatus({ keys, exoWorkspaceId, grantIds }: StatusRequest) {
  const fields = { exoWorkspaceId, grantIds };
  const value = await post({ client: { keys }, url: Step.PairingStatus, fields });
  const result = Schema.decodeUnknownResult(PairingStatus, { onExcessProperty: 'error' })(value);

  if (result._tag === 'Success') {
    const { accepted, retired } = result.success;
    const outstanding = new Set(grantIds);

    if ([...accepted, ...retired].every((id) => outstanding.delete(id))) {
      return { exoWorkspaceId, accepted, retired };
    }
  }

  throw new ServiceUnavailable({ reason: 'exo did not confirm the requested pairings' });
}
