import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { ManagedHttpError } from '../src/managed/http-error.ts';
import { createOAuthClient, installedOAuthProviders, oauthBinding } from '../src/mcp-connections/oauth.ts';

const provider = {
  issuer: 'https://auth.example.test',
  resource: 'https://service.example.test/mcp',
  resourceMetadataUrl: 'https://service.example.test/.well-known/oauth-protected-resource/mcp',
  issuerMetadataUrl: 'https://auth.example.test/.well-known/oauth-authorization-server',
  authorizationEndpoint: 'https://auth.example.test/authorize',
  tokenEndpoint: 'https://auth.example.test/token',
  revocationEndpoint: 'https://auth.example.test/revoke',
  clientId: 'fixture',
  redirectUri: 'https://owner.example.test/api/mcp-connections/callback',
  scopes: ['items:read'],
} as const;
const installation = { id: 'items', label: 'Items', tools: ['list_items'], provider } as const;
const metadata = {
  authorization_response_iss_parameter_supported: true,
  issuer: provider.issuer,
  authorization_endpoint: provider.authorizationEndpoint,
  token_endpoint: provider.tokenEndpoint,
  revocation_endpoint: provider.revocationEndpoint,
  code_challenge_methods_supported: ['S256'],
  response_types_supported: ['code'],
} as const;
const resource = { resource: provider.resource, authorization_servers: [provider.issuer] } as const;
const token = { token_type: 'bearer', access_token: 'fixture-access', expires_in: 3600 } as const;

void test('approval binds the installed resource, exact scopes and tool allowlist', { timeout: 5000 }, async () => {
  const [configured] = installedOAuthProviders([installation]);
  assert.ok(configured !== undefined);
  const binding = await oauthBinding(configured);
  assert.notEqual(binding, await oauthBinding({ ...configured, tools: ['another_tool'] }));
  assert.notEqual(binding, await oauthBinding({ ...configured, provider: { ...provider, scopes: ['another:read'] } }));
  for (const tokenEndpoint of [
    'http://auth.example.test/token',
    'https://localhost/token',
    'https://user@auth.example.test/token',
  ]) {
    assert.throws(() => installedOAuthProviders([{ ...installation, provider: { ...provider, tokenEndpoint } }]));
  }
});

void test(
  'only the PKCE challenge leaves in the redirect and rotation replaces the revoked credential',
  { timeout: 5000 },
  async () => {
    const revoked = new Set<string>();
    const grants: Array<URLSearchParams> = [];
    const client = createOAuthClient({
      provider,
      async fetcher(url, init) {
        assert.equal(init.redirect, 'manual');
        if (url === provider.resourceMetadataUrl) return Response.json(resource);
        if (url === provider.issuerMetadataUrl) return Response.json(metadata);
        const form = init.body;
        assert.ok(form instanceof URLSearchParams);
        if (url === provider.revocationEndpoint) {
          revoked.add(String(form.get('token')));
          return new Response(null);
        }
        assert.equal(url, provider.tokenEndpoint);
        grants.push(form);
        if (form.get('grant_type') === 'authorization_code') {
          return Response.json({ ...token, refresh_token: 'initial' });
        }
        if (form.get('refresh_token') === 'initial') {
          return Response.json({ ...token, refresh_token: 'rotated' });
        }
        return Response.json(token);
      },
    });
    const started = await client.start();
    const query = new URL(started.authorizationUrl).searchParams;
    const expected = createHash('sha256').update(started.codeVerifier).digest('base64url');
    assert.equal(query.get('code_challenge'), expected);
    assert.equal(query.get('state'), started.state);
    assert.ok(!started.authorizationUrl.includes(started.codeVerifier));
    assert.equal(query.get('scope'), 'items:read');
    assert.equal(query.get('resource'), provider.resource);
    const issued = await client.exchange({ code: 'code', codeVerifier: started.codeVerifier });
    assert.equal(grants[0]?.get('code_verifier'), started.codeVerifier);
    assert.equal(grants[0].get('resource'), provider.resource);
    assert.ok(issued.refreshToken !== undefined);
    const { credentials: rotated } = await client.refresh({
      claim: async () => 'rotation',
      refreshToken: issued.refreshToken,
    });
    assert.ok(rotated.refreshToken !== undefined);
    const { credentials: renewed } = await client.refresh({
      claim: async () => 'renewal',
      refreshToken: rotated.refreshToken,
    });
    await client.revoke(renewed);
    assert.deepEqual(revoked, new Set(['rotated', token.access_token]));
  },
);

void test('partial revocation still attempts both credentials and reports failure', { timeout: 5000 }, async () => {
  const attempted = new Set<string>();
  const client = createOAuthClient({
    provider,
    async fetcher(url, { body }) {
      assert.equal(url, provider.revocationEndpoint);
      assert.ok(body instanceof URLSearchParams);
      const value = body.get('token');
      assert.ok(value !== null);
      attempted.add(value);
      return value === 'refresh' ? Response.error() : new Response(null);
    },
  });
  await assert.rejects(
    client.revoke({ accessToken: token.access_token, refreshToken: 'refresh', expiresAtMs: 1 }),
    ManagedHttpError,
  );
  assert.deepEqual(attempted, new Set(['refresh', token.access_token]));
});

void test(
  'untrusted metadata never receives a refresh token and provider errors cannot disclose it',
  { timeout: 5000 },
  async () => {
    const other = 'https://other.example.test';
    for (const document of [
      { ...metadata, authorization_response_iss_parameter_supported: false },
      { ...metadata, issuer: other },
      { ...metadata, token_endpoint: other },
      { ...metadata, code_challenge_methods_supported: ['plain'] },
    ]) {
      const contacted: Array<string> = [];
      const client = createOAuthClient({
        provider,
        async fetcher(url) {
          contacted.push(url);
          if (url === provider.resourceMetadataUrl) return Response.json(resource);
          return Response.json(document);
        },
      });
      await assert.rejects(
        client.refresh({
          claim: async () => assert.fail('unexpected claim before validated discovery'),
          refreshToken: 'sensitive',
        }),
        ManagedHttpError,
      );
      assert.deepEqual(contacted, [provider.resourceMetadataUrl, provider.issuerMetadataUrl]);
    }
    for (const response of [
      Response.redirect(other),
      Response.json({ ...token, scope: 'items:read items:write' }),
      Response.json({ ...token, resource: other }),
      Response.json({ ...token, expires_in: 'sensitive' }),
    ]) {
      const client = createOAuthClient({
        provider,
        async fetcher(url) {
          if (url === provider.resourceMetadataUrl) return Response.json(resource);
          if (url === provider.issuerMetadataUrl) return Response.json(metadata);
          return response;
        },
      });
      await assert.rejects(
        client.refresh({ claim: async () => 'rotation', refreshToken: 'sensitive' }),
        (error: unknown) => error instanceof ManagedHttpError && !String(error).includes('sensitive'),
      );
    }
  },
);
