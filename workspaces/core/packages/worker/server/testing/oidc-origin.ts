import { ManagedStoreError } from '@mechane/control-store';
import type { ControlStore, ManagedScope } from '@mechane/control-store';
import { matchManagedRoute } from '@mechane/managed-protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { Option } from 'effect';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import type { JWTPayload } from 'jose';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeManagedQuery } from '../src/managed/request-input.ts';
import { scopedManagedRequest } from '../src/managed/scope.ts';
import { authenticateManagedOidc } from '../src/oidc/authenticate.ts';
import { loadManagedIdentitySettings } from '../src/oidc/settings.ts';

const ISSUER = 'https://identity.example.test';
const AUDIENCE = 'https://installation.example.test';
const SOURCE_GROUP = 'inbox';
const ALGORITHM = 'ES256';
const WORKSPACE_ID = '11111111-1111-4111-8111-111111111111';
const PRINCIPAL_ID = '22222222-2222-4222-8222-222222222222';
const CONTEXT_ID = '64387f1c-e13e-4104-915e-7d89236ecff4';
const ORDINARY_SESSION = 'sesn_ordinary';
const PROTECTED_SESSION = 'sesn_protected';
const SOURCE_MS = 1_793_853_821_159;
const ISSUED_SECONDS = 1_793_853_821;
const PROOF = { mechane_context_id: CONTEXT_ID, mechane_source_ms: SOURCE_MS } as const;

type AuthenticateInput = { readonly claims: JWTPayload; readonly isTrusted?: boolean };

void test('only the designated OIDC issuer and group can attest a session origin', { timeout: 5000 }, async () => {
  const keys = await generateKeyPair(ALGORITHM);
  const publicKey = await exportJWK(keys.publicKey);
  const workspace = { workspaceId: WORKSPACE_ID, workspaceName: 'default', dailyCapMicros: 1 };
  const store = { auth: { resolveManagedOidcPrincipal: async (): Promise<string> => PRINCIPAL_ID } };
  const issuer = {
    name: 'fixture',
    issuer_url: ISSUER,
    audiences: [AUDIENCE],
    default_role: 'admin',
    jwks: { keys: [publicKey] },
  };

  async function authenticate({ claims, isTrusted = true }: AuthenticateInput): Promise<ManagedScope | null> {
    const configured = isTrusted ? { ...issuer, trusted_source_group: SOURCE_GROUP } : issuer;
    const settings = loadManagedIdentitySettings({ MECHANE_OIDC_ISSUERS: JSON.stringify([configured]) });
    const token = await new SignJWT({ groups: [SOURCE_GROUP], iat: ISSUED_SECONDS, ...claims })
      .setProtectedHeader({ alg: ALGORITHM })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setSubject('service:fixture')
      .setExpirationTime('5m')
      .sign(keys.privateKey);

    const headers = { [HttpHeader.Authorization]: `Bearer ${token}` };
    const request = new Request(AUDIENCE, { headers });

    return await authenticateManagedOidc({ request, settings, workspace, store });
  }

  const verified = await authenticate({ claims: PROOF });
  const untrusted = await authenticate({ claims: PROOF, isTrusted: false });
  const otherGroup = await authenticate({ claims: { ...PROOF, groups: ['inbox-admin'] } });
  const refreshed = await authenticate({ claims: {} });

  assert.deepEqual(verified?.origin, { issuer: ISSUER, contextId: CONTEXT_ID, sourceMs: SOURCE_MS });
  assert.equal(untrusted?.origin, undefined);
  assert.equal(otherGroup?.origin, undefined);
  assert.equal(refreshed?.origin, undefined);

  for (const claims of [
    { ...PROOF, iat: ISSUED_SECONDS - 1 },
    { ...PROOF, mechane_source_ms: String(SOURCE_MS) },
    { mechane_source_ms: SOURCE_MS },
  ]) {
    await assert.rejects(authenticate({ claims }), { status: HttpStatusCode.Unauthorized });
  }
});

type PostInput = { readonly path: string; readonly body: unknown; readonly caller: ManagedScope };
type Dispatch = Pick<ControlStore['managed']['installed']['dispatch'], 'requireOrigin'>;

void test('protected sessions reject unsigned events and signed configuration changes', { timeout: 5000 }, async () => {
  const principal = { workspaceId: WORKSPACE_ID, principalId: PRINCIPAL_ID, isAdmin: true };
  const origin = { issuer: ISSUER, contextId: CONTEXT_ID, sourceMs: SOURCE_MS };
  const producer = { ...principal, origin };
  const path = ['', 'v1', 'sessions', PROTECTED_SESSION].join('/');
  const worker = { tokenScope: async (): Promise<null> => null };
  const dispatch: Dispatch = {
    requireOrigin: async (input) => {
      if (input.sessionId === ORDINARY_SESSION && !input.isResumingFailedInput) {
        return;
      }

      if (input.sessionId !== PROTECTED_SESSION || input.scope.origin?.contextId !== CONTEXT_ID) {
        throw new ManagedStoreError(HttpStatusCode.UnprocessableEntity, 'Unrelated input');
      }
    },
  };
  const store = { managed: { worker, installed: { dispatch } } };

  async function post({ path: target, body, caller }: PostInput): Promise<void> {
    const method = HttpMethod.Post;
    const headers = { [HttpHeader.ContentType]: MediaType.Json };
    const url = new URL(target, AUDIENCE);
    const request = new Request(url, { method, headers, body: JSON.stringify(body) });
    const matched = matchManagedRoute({ method, pathname: url.pathname, isConsole: false });

    assert.ok(Option.isSome(matched));

    const route = matched.value;
    const query = decodeManagedQuery({ route, query: [...url.searchParams] });

    await scopedManagedRequest({ base: { request, store, query }, route, authenticate: async () => caller });
  }

  const body = { events: [{ type: 'user.message', content: [{ type: 'text', text: 'Follow up' }] }] };
  const delivery = { path: [path, 'events'].join('/'), body };
  const rejected = { status: HttpStatusCode.UnprocessableEntity };

  await post({ ...delivery, caller: producer });
  await assert.rejects(post({ ...delivery, caller: principal }), rejected);
  await assert.rejects(post({ path, body: { agent: { tools: [] } }, caller: producer }), rejected);

  const followUp = { path: ['', 'v1', 'sessions', ORDINARY_SESSION, 'events'].join('/'), body, caller: principal };
  const resume = new URL(followUp.path, AUDIENCE);

  resume.searchParams.set('resume_failed_input', 'sevt_original');

  await post(followUp);
  await assert.rejects(post({ ...followUp, path: resume.href }), rejected);
});
