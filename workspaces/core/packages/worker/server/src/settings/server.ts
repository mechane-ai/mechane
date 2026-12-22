import { ServiceOrigin } from '@mechane/deployment';
import { RecordId } from '@mechane/records';
import { DEFAULT_AUTH_RATE_LIMITS, hashAuthToken, KEY_LIFETIME_MAX_SECONDS } from '@mechane/runtime';
import type { AuthenticationConfiguration, RuntimeConfiguration } from '@mechane/runtime';
import { Redacted, Schema } from 'effect';
import { createHmac } from 'node:crypto';
import { loadManagedServiceCredentials } from '../managed/service-credentials.ts';
import type { ManagedServiceCredentials } from '../managed/service-credentials.ts';
import { installedOAuthProviders } from '../mcp-connections/oauth.ts';
import type { InstalledOAuthProvider } from '../mcp-connections/oauth.ts';
import type { SettingsEnvironment } from './environment.ts';
import { integerSetting, jsonSetting, optionalSetting, requiredSetting } from './environment.ts';

const IdentitySchema = Schema.Struct({ provider: Schema.Literal('github'), subject: Schema.NonEmptyString });
const IdentitiesSchema = Schema.Array(IdentitySchema);
const AllowedIdentitiesSchema = Schema.NullOr(IdentitiesSchema);
const DAY_SECONDS = 86_400;
const DEFAULT_LOGIN_DAYS = 30;
const DEFAULT_NAMED_KEY_DAYS = 365;
const DEFAULT_BOOTSTRAP_NAME = 'Softmax';
const KeyLifetimeSchema = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: KEY_LIFETIME_MAX_SECONDS }));
const PositiveInteger = Schema.Int.check(Schema.isGreaterThan(0));
const RateLimitSchema = Schema.Struct({ requests: PositiveInteger, windowSeconds: PositiveInteger });

const RateLimitsSchema = Schema.Struct({
  address: RateLimitSchema,
  deviceStart: RateLimitSchema,
  principal: RateLimitSchema,
  codeAttempt: RateLimitSchema,
});

export type ExoImportKeys = { readonly authorization: Redacted.Redacted; readonly wake: Redacted.Redacted };

export type ServerSettings = {
  readonly exoImportKeys: ExoImportKeys | null;
  readonly isTrustedProxy: boolean;
  readonly authentication: AuthenticationConfiguration;
  readonly managedIdentity: ManagedServiceCredentials;
  readonly mcpProviders: ReadonlyArray<InstalledOAuthProvider>;
};

type ServerSettingsInput = { readonly runtime: RuntimeConfiguration; readonly environment: SettingsEnvironment };

export function loadExoRegistration(environment: SettingsEnvironment) {
  const secret = environment['MECHANE_EXO_CLIENT_SECRET'];

  if (secret === undefined) {
    return null;
  }

  const origin = optionalSetting({ environment, name: 'MECHANE_EXO_ORIGIN', fallback: 'https://exo.systems' });
  const registeredOrigin = Schema.decodeUnknownSync(ServiceOrigin)(origin);
  const redirect = new URL('/v1/oauth/mechane/callback', registeredOrigin);
  const key = Schema.decodeUnknownSync(Schema.NonEmptyString)(secret);

  const sharingClient = { redirectUri: redirect.href, secretHash: hashAuthToken(key) };

  if (redirect.origin !== 'https://exo.systems') {
    return { sharingClient, importKeys: null };
  }

  const authorization = createHmac('sha256', key).update('exo-imports-v1').digest('base64url');
  const wake = createHmac('sha256', key).update('exo-import-wake-v1').digest('base64url');

  return { sharingClient, importKeys: { authorization: Redacted.make(authorization), wake: Redacted.make(wake) } };
}

function loadGithubOAuth(environment: SettingsEnvironment): AuthenticationConfiguration['githubOAuth'] {
  const clientId = environment['MECHANE_GITHUB_CLIENT_ID'];
  const clientSecret = environment['MECHANE_GITHUB_CLIENT_SECRET'];

  if (clientId === undefined && clientSecret === undefined) {
    return null;
  }

  const isCredential = Schema.is(Schema.NonEmptyString);

  if (!isCredential(clientId) || !isCredential(clientSecret)) {
    throw new Error('GitHub browser sign-in requires both a client ID and a client secret');
  }

  return { clientId, clientSecret };
}

function loadGithubOrigin(environment: SettingsEnvironment) {
  const githubWebOriginSetting = optionalSetting({
    environment,
    name: 'MECHANE_GITHUB_WEB_ORIGIN',
    fallback: 'https://github.com',
  });

  const githubWebOrigin = Schema.decodeUnknownResult(ServiceOrigin)(githubWebOriginSetting);

  if (githubWebOrigin._tag === 'Failure') {
    throw new Error('Invalid server origin MECHANE_GITHUB_WEB_ORIGIN');
  }

  return githubWebOrigin.success.origin;
}

export function loadServerSettings({ runtime, environment }: ServerSettingsInput): ServerSettings {
  const exo = loadExoRegistration(environment);
  const allowedIdentities = jsonSetting({ environment, name: 'MECHANE_ALLOWED_IDENTITIES', fallback: 'null' });
  const administrators = jsonSetting({ environment, name: 'MECHANE_ADMINISTRATOR_IDENTITIES', fallback: '[]' });
  const mcpProviders = jsonSetting({ environment, name: 'MECHANE_MCP_OAUTH_PROVIDERS', fallback: '[]' });

  const rateLimits = jsonSetting({
    environment,
    name: 'MECHANE_AUTH_RATE_LIMITS',
    fallback: JSON.stringify(DEFAULT_AUTH_RATE_LIMITS),
  });

  const bootstrapWorkspaceId = requiredSetting({ environment, name: 'MECHANE_BOOTSTRAP_WORKSPACE_ID' });

  const loginKeyLifetimeSeconds = integerSetting({
    environment,
    name: 'MECHANE_LOGIN_KEY_LIFETIME_SECONDS',
    fallback: DAY_SECONDS * DEFAULT_LOGIN_DAYS,
  });

  const namedKeyLifetimeSeconds = integerSetting({
    environment,
    name: 'MECHANE_NAMED_KEY_LIFETIME_SECONDS',
    fallback: DAY_SECONDS * DEFAULT_NAMED_KEY_DAYS,
  });

  return {
    exoImportKeys: exo?.importKeys ?? null,
    managedIdentity: loadManagedServiceCredentials(environment),
    mcpProviders: installedOAuthProviders(mcpProviders),
    isTrustedProxy:
      Schema.decodeUnknownSync(Schema.Literals(['true', 'false']))(
        optionalSetting({ environment, name: 'MECHANE_TRUSTED_PROXY', fallback: 'false' }),
      ) === 'true',
    authentication: {
      origin: runtime.publicOrigin,
      sharingClient: exo?.sharingClient ?? null,
      githubOAuth: loadGithubOAuth(environment),
      githubWebOrigin: loadGithubOrigin(environment),
      githubApiOrigin: runtime.githubApiOrigin,
      allowedIdentities: Schema.decodeUnknownSync(AllowedIdentitiesSchema)(allowedIdentities),
      administrators: Schema.decodeUnknownSync(IdentitiesSchema)(administrators),
      rateLimits: Schema.decodeUnknownSync(RateLimitsSchema)(rateLimits),
      bootstrapWorkspaceId: Schema.decodeUnknownSync(RecordId)(bootstrapWorkspaceId),
      bootstrapWorkspaceName: optionalSetting({
        environment,
        name: 'MECHANE_BOOTSTRAP_WORKSPACE_NAME',
        fallback: DEFAULT_BOOTSTRAP_NAME,
      }),
      dailyCapMicros: runtime.maxDailyAllowanceMicros,
      loginKeyLifetimeSeconds: Schema.decodeUnknownSync(KeyLifetimeSchema)(loginKeyLifetimeSeconds),
      namedKeyLifetimeSeconds: Schema.decodeUnknownSync(KeyLifetimeSchema)(namedKeyLifetimeSeconds),
    },
  };
}
