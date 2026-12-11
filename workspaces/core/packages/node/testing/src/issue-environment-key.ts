import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import assert from 'node:assert/strict';

const EnvironmentKey = Schema.Struct({ key: Schema.NonEmptyString, expires_at: Schema.String });
const MS_PER_DAY = 86_400_000;
const KEY_REQUEST_TIMEOUT_MS = 10_000;

function environmentKeyPath({ environmentId }: { readonly environmentId: string }): string {
  return `/internal/managed/environments/${encodeURIComponent(environmentId)}/keys`;
}

export async function issueEnvironmentKey({
  origin,
  environmentId,
  token,
  expiresInDays,
}: {
  readonly origin: URL;
  readonly environmentId: string;
  readonly token: string;
  readonly expiresInDays?: number;
}): Promise<string> {
  const url = new URL(environmentKeyPath({ environmentId }), origin);
  if (expiresInDays !== undefined) {
    url.searchParams.set('expires_in_days', String(expiresInDays));
  }

  const response = await fetch(url, {
    method: HttpMethod.Post,
    headers: { [HttpHeader.Authorization]: `Bearer ${token}` },
    signal: AbortSignal.timeout(KEY_REQUEST_TIMEOUT_MS),
  });

  assert.equal(response.status, HttpStatusCode.Ok, 'Environment worker key provisioning failed');

  const key = Schema.decodeUnknownSync(EnvironmentKey)(await response.json());

  if (expiresInDays !== undefined) {
    assert.equal(Math.round((Date.parse(key.expires_at) - Date.now()) / MS_PER_DAY), expiresInDays);
  }

  return key.key;
}
