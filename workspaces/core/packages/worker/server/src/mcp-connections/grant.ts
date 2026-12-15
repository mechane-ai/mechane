import { readPersonalMcp } from '@mechane/runtime';
import { Redacted, Schema } from 'effect';
import { createOAuthClient, OAuthTokens } from './oauth.ts';
import { activeConsent, unavailable } from './registry.ts';
import type { Consent, Selection } from './registry.ts';

const decodeTokens = Schema.decodeUnknownSync(Schema.fromJsonString(OAuthTokens));
const READ_TIMEOUT_MS = 30_000;

async function revoke(current: Consent, tokens: OAuthTokens) {
  try {
    const client = createOAuthClient({ provider: current.installation.provider });

    await client.revoke(tokens);

    return true;
  } catch {
    return false;
  }
}

export async function saveGrant(current: Consent, revision: string, tokens: OAuthTokens) {
  const { scope, serverId, binding, records } = current;
  const secret = Redacted.make(JSON.stringify(tokens));

  const saved = await records.save({ scope, serverId, binding, revision, secret }).catch(() => false);
  if (!saved) {
    await revoke(current, tokens);

    return unavailable();
  }
}

async function authorize(current: Consent) {
  const { scope, serverId, binding, records } = current;
  const target = { scope, serverId, binding };
  const grant = await records.readGrant(target);
  if (grant === null) return unavailable();

  const tokens = decodeTokens(Redacted.value(grant.secret));

  const remainingMs = tokens.expiresAtMs - Date.now();
  if (remainingMs > READ_TIMEOUT_MS || (remainingMs > 0 && tokens.refreshToken === undefined)) {
    return Redacted.make(tokens.accessToken);
  }

  if (tokens.refreshToken === undefined) {
    await records.disconnect({ scope, serverId, revision: grant.revision });

    return unavailable();
  }

  const client = createOAuthClient({ provider: current.installation.provider });
  const { revision, credentials } = await client.refresh({
    refreshToken: tokens.refreshToken,
    claim: () => records.claimRefresh({ ...target, revision: grant.revision }),
  });

  await saveGrant(current, revision, credentials);

  return Redacted.make(credentials.accessToken);
}

export async function disconnect(selection: Selection) {
  const { scope, serverId, records } = selection;
  const current = await activeConsent(selection);
  if (current === null) {
    await records.disconnect({ scope, serverId });

    return { revoked: false };
  }
  const grant = await records.readGrant({ scope, serverId, binding: current.binding });

  if (grant === null || !(await records.disconnect({ scope, serverId, revision: grant.revision }))) {
    return unavailable();
  }

  const tokens = decodeTokens(Redacted.value(grant.secret));

  return { revoked: await revoke(current, tokens) };
}

type ReadRequest = { readonly tool: string; readonly input: Readonly<Record<string, unknown>> };

export async function readConnection(selection: Selection, request: ReadRequest) {
  const current = await activeConsent(selection);
  if (current === null || !current.allowedTools.includes(request.tool)) return unavailable();

  const text = await readPersonalMcp({
    serverUrl: current.installation.provider.resource,
    allowedHosts: [new URL(current.installation.provider.resource).hostname],
    toolName: request.tool,
    allowedTools: current.allowedTools,
    input: request.input,
    authorize: () => authorize(current),
    signal: AbortSignal.timeout(READ_TIMEOUT_MS),
  });

  const latest = await activeConsent(selection);
  if (latest?.binding !== current.binding) return unavailable();

  return { text };
}
