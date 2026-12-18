import {
  bearerAuthorization,
  ExoAgentId,
  ExoImportSettings,
  ExoImportTarget,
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
import { readJsonBody } from '../http/body.ts';
import type { ExoImportKeys } from '../settings/server.ts';

const HANDOFF_TIMEOUT_MS = 15_000;
const HANDOFF_MAX_BYTES = 64 * BYTES_PER_KIBIBYTE;
const SOURCE_LIMIT = 16;
const Step = {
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

const manifest = Schema.Struct({
  batchId: RecordId,
  exoWorkspaceId: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,62}$/u)),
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
  readonly client: ImportClient;
  readonly url: (typeof Step)[keyof typeof Step];
  readonly fields: object;
};

async function post({ client, url, fields }: Handoff): Promise<unknown> {
  const { ticket, workspaceId, ownerGithubId, keys } = client;
  const token = Redacted.value(keys.authorization);
  const headers = {
    [HttpHeader.Authorization]: bearerAuthorization({ token }),
    [HttpHeader.ContentType]: MediaType.Json,
  };

  try {
    const response = await fetch(url, {
      method: HttpMethod.Post,
      redirect: 'manual',
      signal: AbortSignal.timeout(HANDOFF_TIMEOUT_MS),
      body: JSON.stringify({ ticket, workspaceId, ownerGithubId, ...fields }),
      headers,
    });

    if (response.status === HttpStatusCode.Ok && !response.redirected) {
      return await readJsonBody(response, HANDOFF_MAX_BYTES);
    }

    await response.body?.cancel();
  } catch {
    throw new ServiceUnavailable({ reason: 'Could not contact exo to install the imports' });
  }

  throw new RequestConflict({ reason: 'Review the import request in exo with the same GitHub account' });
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
