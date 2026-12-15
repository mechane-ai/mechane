import { HttpHeader, HttpMethod, HttpStatusCode, WorkspaceId } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import type { RequestHandler } from '../application.ts';
import { readCookie } from '../auth/cookies.ts';
import { authPage } from '../auth/page.ts';
import type { MembershipAuthorizer, RequestAuthenticator } from '../http/types.ts';
import { saveGrant } from './grant.ts';
import { createOAuthClient } from './oauth.ts';
import { browserOwner, CALLBACK_PATH, consent, matchingConsent, unavailable } from './registry.ts';
import type { Registry, Selection } from './registry.ts';

type Callback = Registry & {
  readonly authenticate: RequestAuthenticator;
  readonly authorizeMembership: MembershipAuthorizer;
};

export async function beginAuthorization(selection: Selection, allowedTools: ReadonlyArray<string>) {
  const { installation, binding } = await consent(selection, allowedTools);
  const { scope, sessionId, records, serverId } = selection;
  const client = createOAuthClient({ provider: installation.provider });
  const pending = await client.start();
  const state = `${scope.workspaceId}.${pending.state}`;
  const url = new URL(pending.authorizationUrl);

  url.searchParams.set('state', state);

  const secret = Redacted.make(pending.codeVerifier);
  const started = await records.begin({ scope, sessionId, state, secret, serverId, binding });
  if (!started) return unavailable();

  return { authorization_url: url.href };
}

function single(query: URLSearchParams, name: string) {
  const entries = query.getAll(name);
  const value = entries[0];
  if (entries.length !== 1 || value === undefined || value.length === 0) return unavailable();

  return value;
}

async function finish(options: Callback, request: Request, peerAddress?: string | null) {
  const fields: Record<string, string> = { view: 'connections' };
  try {
    const query = new URL(request.url).searchParams;
    const state = single(query, 'state');
    const workspaceId = Schema.decodeUnknownSync(WorkspaceId)(state.split('.')[0]);
    const caller = await options.authenticate(request, peerAddress);
    const owner = browserOwner(caller, workspaceId);
    const role = await options.authorizeMembership({ caller, workspaceId });
    if (role !== 'owner') return unavailable();

    fields['workspace'] = workspaceId;

    const pending = await options.records.consume({ ...owner, state });
    if (pending === null) return unavailable();

    fields['provider'] = pending.serverId;

    if (query.has('error')) return unavailable();

    const selection = { ...options, ...owner, serverId: pending.serverId };
    const current = await matchingConsent(selection, pending.binding);
    if (current === null || single(query, 'iss') !== current.installation.provider.issuer) return unavailable();

    const client = createOAuthClient({ provider: current.installation.provider });
    const tokens = await client.exchange({ code: single(query, 'code'), codeVerifier: Redacted.value(pending.secret) });

    await saveGrant(current, pending.revision, tokens);
    return new URLSearchParams({ ...fields, authorization: 'success' });
  } catch {
    return new URLSearchParams({ ...fields, authorization: 'failed' });
  }
}

function resumePage() {
  // A cross-site return from the issuer omits the Strict session cookie until a first-party navigation.
  const scriptNonce = crypto.randomUUID();
  const content = `<p>Completing authorization…</p><script nonce="${scriptNonce}">const url = new URL(location.href);url.searchParams.set('resume','1');location.replace(url.href)</script>`;
  const headers = new Headers({ [HttpHeader.ReferrerPolicy]: 'no-referrer' });

  return authPage({ title: 'Connect account', content, headers, scriptNonce });
}

export function createCallback(options: Callback): RequestHandler {
  return async function handleCallback(request, peerAddress) {
    const url = new URL(request.url);
    if (url.pathname !== CALLBACK_PATH || request.method !== HttpMethod.Get) return null;

    const { origin } = options;
    if (!url.searchParams.has('resume') && readCookie({ request, origin, name: 'session' }) === null) {
      return resumePage();
    }

    const destination = new URL('/console/', origin);
    const outcome = await finish(options, request, peerAddress);
    destination.search = outcome.toString();

    const headers = {
      [HttpHeader.Location]: destination.href,
      [HttpHeader.ReferrerPolicy]: 'no-referrer',
      [HttpHeader.CacheControl]: 'no-store',
    };

    return new Response(null, { status: HttpStatusCode.Found, headers });
  };
}
