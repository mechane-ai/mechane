import { PublicHostname } from '@mechane/deployment';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { Result, Schema } from 'effect';
import { base64url } from 'jose';
import { readJsonBody } from '../http/body.ts';
import { ManagedHttpError } from '../managed/http-error.ts';

const TIMEOUT_MS = 10_000;
const RESPONSE_MAX_BYTES = 65_536;
const RANDOM_BYTES = 32;
const MS_PER_SECOND = 1000;

const Endpoint = Schema.String.check(
  Schema.makeFilter((value) => {
    const address = URL.parse(value);
    if (address === null || address.protocol !== 'https:' || address.port !== '') {
      return false;
    }

    if (address.username !== '' || address.password !== '' || value.includes('?') || value.includes('#')) {
      return false;
    }

    return (
      (address.href === value || address.origin === value) &&
      Schema.is(PublicHostname)(address.hostname) &&
      !/\.(?:localhost|local|internal|intranet|home|lan|arpa|onion)$/u.test(address.hostname)
    );
  }),
);

const Scope = Schema.String.check(Schema.isPattern(/^[\x21\x23-\x5b\x5d-\x7e]+$/u));
const Identifier = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9_.-]+$/u));
const UniqueNames = Schema.Array(Identifier).check(Schema.isMinLength(1), Schema.isUnique());
const Scopes = Schema.Array(Scope).check(Schema.isMinLength(1), Schema.isUnique());
const OAuthProvider = Schema.Struct({
  resource: Endpoint,
  resourceMetadataUrl: Endpoint,
  issuer: Endpoint,
  issuerMetadataUrl: Endpoint,
  authorizationEndpoint: Endpoint,
  tokenEndpoint: Endpoint,
  revocationEndpoint: Endpoint,
  redirectUri: Endpoint,
  clientId: Schema.NonEmptyString,
  scopes: Scopes,
}).check(
  Schema.makeFilter((provider) => {
    const resource = new URL(provider.resource);
    const issuer = new URL(provider.issuer);

    return (
      resource.origin === new URL(provider.resourceMetadataUrl).origin &&
      issuer.origin === new URL(provider.issuerMetadataUrl).origin &&
      provider.tokenEndpoint !== provider.revocationEndpoint
    );
  }),
);
type OAuthProvider = typeof OAuthProvider.Type;

const Installation = Schema.Struct({
  id: Identifier,
  label: Schema.NonEmptyString,
  tools: UniqueNames,
  provider: OAuthProvider,
});
export type InstalledOAuthProvider = typeof Installation.Type;

export function installedOAuthProviders(value: unknown): ReadonlyArray<InstalledOAuthProvider> {
  try {
    const decode = Schema.decodeUnknownSync(Schema.Array(Installation), { onExcessProperty: 'error' });
    const installations = decode(value);
    const ids = new Set(installations.map(({ id }) => id));
    if (ids.size === installations.length) {
      return installations;
    }
  } catch {
    throw new Error('Invalid installed MCP OAuth provider configuration');
  }
  throw new Error('Duplicate installed MCP OAuth provider identifiers');
}

async function digest(value: string): Promise<string> {
  const encoded = new TextEncoder().encode(value);
  const hash = await crypto.subtle.digest('SHA-256', encoded);

  return base64url.encode(new Uint8Array(hash));
}

export async function oauthBinding(installation: InstalledOAuthProvider): Promise<string> {
  return await digest(JSON.stringify(installation));
}

const ResourceMetadata = Schema.Struct({
  resource: Schema.String,
  authorization_servers: Schema.Array(Schema.String),
  scopes_supported: Schema.optionalKey(Schema.Array(Schema.String)),
});
const IssuerMetadata = Schema.Struct({
  authorization_response_iss_parameter_supported: Schema.Literal(true),
  issuer: Schema.String,
  authorization_endpoint: Schema.String,
  token_endpoint: Schema.String,
  revocation_endpoint: Schema.String,
  code_challenge_methods_supported: Schema.Array(Schema.String),
  response_types_supported: Schema.Array(Schema.String),
  scopes_supported: Schema.optionalKey(Schema.Array(Schema.String)),
});

const AccessToken = Schema.String.check(Schema.isPattern(/^[a-zA-Z0-9._~+/-]+=*$/u));
const TokenResponse = Schema.Struct({
  access_token: AccessToken,
  token_type: Schema.String,
  expires_in: Schema.Int.check(Schema.isGreaterThan(0)),
  refresh_token: Schema.optionalKey(Schema.NonEmptyString),
  scope: Schema.optionalKey(Schema.String),
  resource: Schema.optionalKey(Schema.String),
});

export const OAuthTokens = Schema.Struct({
  accessToken: AccessToken,
  refreshToken: Schema.optionalKey(Schema.NonEmptyString),
  expiresAtMs: Schema.Int.check(Schema.isGreaterThan(0)),
});
export type OAuthTokens = typeof OAuthTokens.Type;

type ClientOptions = {
  readonly provider: OAuthProvider;
  readonly fetcher?: (url: string, init: RequestInit) => Promise<Response>;
};
type Authorization = { readonly authorizationUrl: string; readonly state: string; readonly codeVerifier: string };
type Exchange = { readonly code: string; readonly codeVerifier: string };
type Refresh = { readonly refreshToken: string; readonly claim: () => Promise<string | null> };
type Refreshed = { readonly revision: string; readonly credentials: OAuthTokens };
type OAuthClient = {
  readonly start: () => Promise<Authorization>;
  readonly exchange: (input: Exchange) => Promise<OAuthTokens>;
  readonly refresh: (input: Refresh) => Promise<Refreshed>;
  readonly revoke: (tokens: OAuthTokens) => Promise<void>;
};

function refused(): ManagedHttpError {
  return new ManagedHttpError(HttpStatusCode.BadGateway, 'MCP OAuth provider request failed');
}

function randomValue(): string {
  return base64url.encode(crypto.getRandomValues(new Uint8Array(RANDOM_BYTES)));
}

export function createOAuthClient({ provider: input, fetcher = fetch }: ClientOptions): OAuthClient {
  const provider = Schema.decodeUnknownSync(OAuthProvider)(input);
  const scope = provider.scopes.join(' ');

  async function request(url: string, body?: URLSearchParams): Promise<unknown> {
    try {
      const options: RequestInit = {
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { [HttpHeader.Accept]: MediaType.Json },
      };
      if (body !== undefined) {
        options.method = HttpMethod.Post;
        options.body = body;
      }
      const response = await fetcher(url, options);
      if (response.status !== HttpStatusCode.Ok || response.redirected) {
        await response.body?.cancel();
        throw refused();
      }
      if (url === provider.revocationEndpoint && body !== undefined) {
        await response.body?.cancel();
        return undefined;
      }
      return await readJsonBody(response, RESPONSE_MAX_BYTES);
    } catch {
      throw refused();
    }
  }

  async function discover(): Promise<void> {
    const [resourceDocument, issuerDocument] = await Promise.all([
      request(provider.resourceMetadataUrl),
      request(provider.issuerMetadataUrl),
    ]);
    const resourceResult = Schema.decodeUnknownResult(ResourceMetadata)(resourceDocument);
    const issuerResult = Schema.decodeUnknownResult(IssuerMetadata)(issuerDocument);
    if (Result.isFailure(resourceResult) || Result.isFailure(issuerResult)) throw refused();

    const resource = resourceResult.success;
    const issuer = issuerResult.success;
    if (
      resource.resource !== provider.resource ||
      !resource.authorization_servers.includes(provider.issuer) ||
      issuer.issuer !== provider.issuer ||
      issuer.authorization_endpoint !== provider.authorizationEndpoint ||
      issuer.token_endpoint !== provider.tokenEndpoint ||
      issuer.revocation_endpoint !== provider.revocationEndpoint ||
      !issuer.code_challenge_methods_supported.includes('S256') ||
      !issuer.response_types_supported.includes('code')
    ) {
      throw refused();
    }
    for (const supported of [resource.scopes_supported, issuer.scopes_supported]) {
      if (supported !== undefined && !provider.scopes.every((name) => supported.includes(name))) {
        throw refused();
      }
    }
  }

  async function tokens(grant: Readonly<Record<string, string>>): Promise<OAuthTokens> {
    const form = new URLSearchParams({ client_id: provider.clientId, resource: provider.resource, ...grant });
    const issuedAtMs = Date.now();
    const result = Schema.decodeUnknownResult(TokenResponse)(await request(provider.tokenEndpoint, form));
    if (Result.isFailure(result)) {
      throw refused();
    }
    const response = result.success;
    const granted = new Set((response.scope ?? scope).split(' '));
    const expiresAtMs = issuedAtMs + response.expires_in * MS_PER_SECOND;
    if (
      response.token_type.toLowerCase() !== 'bearer' ||
      !Number.isSafeInteger(expiresAtMs) ||
      expiresAtMs <= Date.now() ||
      (response.resource !== undefined && response.resource !== provider.resource) ||
      granted.size !== provider.scopes.length ||
      !provider.scopes.every((name) => granted.has(name))
    ) {
      throw refused();
    }
    const refreshToken = response.refresh_token ?? grant['refresh_token'];
    const credentials = { accessToken: response.access_token, expiresAtMs };
    if (refreshToken === undefined) {
      return credentials;
    }
    return { ...credentials, refreshToken };
  }

  async function revokeToken(token: string, hint: string): Promise<void> {
    const form = new URLSearchParams({ client_id: provider.clientId, token, token_type_hint: hint });
    await request(provider.revocationEndpoint, form);
  }

  return {
    async start() {
      await discover();
      const state = randomValue();
      const codeVerifier = randomValue();
      const url = new URL(provider.authorizationEndpoint);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: provider.clientId,
        redirect_uri: provider.redirectUri,
        resource: provider.resource,
        scope,
        state,
        code_challenge_method: 'S256',
        code_challenge: await digest(codeVerifier),
      }).toString();

      return { authorizationUrl: url.href, state, codeVerifier };
    },
    async exchange({ code, codeVerifier }) {
      await discover();
      return await tokens({
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
        redirect_uri: provider.redirectUri,
      });
    },
    async refresh({ refreshToken, claim }) {
      await discover();
      const revision = await claim();
      if (revision === null) throw refused();
      const credentials = await tokens({ grant_type: 'refresh_token', refresh_token: refreshToken, scope });
      return { revision, credentials };
    },
    async revoke({ accessToken, refreshToken }) {
      const requests = [revokeToken(accessToken, 'access_token')];
      if (refreshToken !== undefined) requests.push(revokeToken(refreshToken, 'refresh_token'));
      const results = await Promise.allSettled(requests);
      if (results.some((result) => result.status === 'rejected')) throw refused();
    },
  };
}
