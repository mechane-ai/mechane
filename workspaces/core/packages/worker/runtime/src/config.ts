import type { CredentialKeyring } from '@mechane/control-store';
import {
  ADDITIONAL_HOSTS_MAX_COUNT,
  OriginProtocol,
  PublicHostname,
  SANDBOX_VARIABLES,
  SandboxWebAccess,
  SecureOrigin,
  ServiceOrigin,
} from '@mechane/deployment';
import { assertDistinctModelIdentifiers, gatewayCredentials, OffersSchema } from '@mechane/model-gateway';
import type { GatewayCredentials, ModelOffer } from '@mechane/model-gateway';
import { SHA256_PATTERN } from '@mechane/records';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import { extractImageDigest, SandboxToolsVariable } from '@mechane/sandbox-wire';
import type { ImageDigest, SandboxTools } from '@mechane/sandbox-wire';
import { Effect, Option, Predicate, Record, Redacted, Schema } from 'effect';
import { readManagedGitSettings } from './managed/git/settings.ts';
import type { ManagedGitSettings } from './managed/git/settings.ts';
import { readManagedMcpSettings } from './managed/mcp/settings.ts';
import type { ManagedMcpSettings } from './managed/mcp/settings.ts';
import { readManagedWebSettings } from './managed/tools/web-settings.ts';
import type { ManagedWebSettings } from './managed/tools/web-settings.ts';

const SecretBinding = Schema.Struct({ get: Schema.declare(Predicate.isFunction) });
const HyperdriveBinding = Schema.Struct({ connectionString: Schema.NonEmptyString });

const KeyringSchema = Schema.Struct({
  current: Schema.NonEmptyString,
  keys: Schema.Record(Schema.NonEmptyString, Schema.String),
});

const DEFAULT_MAX_CONNECTIONS = 8;
const DEFAULT_DAILY_CAP_MICROS = 50_000_000;
const DEFAULT_MAX_MACHINES = 10;
const ZERO_MACHINE_LIMIT: ReadonlySet<unknown> = new Set(['0', 0]);
const DEFAULT_SANDBOX_IMAGE = 'ghcr.io/mechane-ai/worker-agent:latest';
const DEFAULT_TENSORLAKE_API_URL = 'https://api.tensorlake.ai';
const DEFAULT_MODAL_APP_NAME = 'mechane-sandboxes';
const DISABLED_SANDBOX_ORIGIN = 'https://sandbox.invalid';
const DISABLED_SANDBOX_BEARER = 'disabled-sandbox-service-key';
const WORKER_IDLE_MIN_MS = 1000;
const WORKER_IDLE_MAX_MS = 3_600_000;
const SECRET_CACHE_TTL_MS = 300_000;

type CachedSecret = { readonly value: string; readonly expiresAtMs: number };
type SecretBindingValue = typeof SecretBinding.Type;

function createSecretCache() {
  const entries = new WeakMap<object, CachedSecret>();

  return {
    async read(binding: SecretBindingValue): Promise<string> {
      const cached = entries.get(binding);

      if (cached !== undefined && Date.now() < cached.expiresAtMs) {
        return cached.value;
      }

      const secret: unknown = await Reflect.apply(binding.get, binding, []);
      const value = Schema.decodeUnknownSync(Schema.String)(secret);

      entries.set(binding, { value, expiresAtMs: Date.now() + SECRET_CACHE_TTL_MS });

      return value;
    },
  };
}

const secretCache = createSecretCache();

export type SandboxRuntimeConfiguration = {
  readonly provider: PluggableSandboxProvider;
  readonly origin: string;
  readonly bearer: Redacted.Redacted;
  readonly image: string;
  readonly guestImageDigest: ImageDigest | null;
  readonly additionalTools: SandboxTools;
  readonly webAccess: SandboxWebAccess;
  readonly additionalHosts: ReadonlyArray<PublicHostname>;
  readonly workerIdleMs: number | null;
  readonly tensorlake: { readonly apiKey: Redacted.Redacted | null; readonly baseUrl: string };
  readonly modal: {
    readonly baseUrl: string | null;
    readonly bearerToken: Redacted.Redacted | null;
    readonly appName: string;
  };
};

export type RuntimeConfiguration = {
  readonly databaseUrl: Redacted.Redacted;
  readonly credentialKeyring: Redacted.Redacted<CredentialKeyring>;
  readonly maxConnections: number;
  readonly maxDailyAllowanceMicros: number;
  readonly maxMachines: number;
  readonly managedMcp: ManagedMcpSettings;
  readonly managedGit: ManagedGitSettings;
  readonly managedWeb: ManagedWebSettings;
  readonly githubApiOrigin: string;
  readonly publicOrigin: string;
  readonly toolOrigin: string;
  readonly model: {
    readonly upstreamUrl: string;
    readonly credentials: GatewayCredentials;
    readonly offers: ReadonlyArray<ModelOffer>;
  };
  readonly sandbox: SandboxRuntimeConfiguration;
};

export type RuntimeEnvironment = Readonly<Record<string, unknown>>;

const SECRET_SETTINGS = [
  'MECHANE_DATABASE_URL',
  'MECHANE_CREDENTIAL_KEYRING',
  'MECHANE_MODEL_UPSTREAM_KEY',
  'MECHANE_MODEL_ASSERTION_BEARER',
  'MECHANE_SANDBOX_SERVICE_KEY',
  'MECHANE_TENSORLAKE_API_KEY',
  'MECHANE_MODAL_BRIDGE_TOKEN',
  'MECHANE_GITHUB_CLIENT_SECRET',
  'MECHANE_EXO_CLIENT_SECRET',
  'MECHANE_SERVER_API_KEY',
  'MECHANE_AGENT_IDENTITY_PRIVATE_KEY_PEM',
] as const;

export async function resolveRuntimeEnvironment({
  environment,
}: {
  readonly environment: RuntimeEnvironment;
}): Promise<RuntimeEnvironment> {
  const resolved: Record<string, unknown> = { ...environment };

  const entries = await Promise.all(
    SECRET_SETTINGS.map(async (name) => {
      const binding = environment[name];

      if (!Schema.is(SecretBinding)(binding)) {
        return null;
      }

      return [name, await secretCache.read(binding)] as const;
    }),
  );

  for (const entry of entries) {
    if (entry !== null) {
      resolved[entry[0]] = entry[1];
    }
  }

  return resolved;
}

function runtimeDatabaseUrl(environment: RuntimeEnvironment): string {
  const hyperdrive = environment['HYPERDRIVE'];

  if (Schema.is(HyperdriveBinding)(hyperdrive)) {
    return hyperdrive.connectionString;
  }

  return requiredEnvironment(environment, 'MECHANE_DATABASE_URL');
}

function requiredEnvironment(environment: RuntimeEnvironment, name: string): string {
  const value = environment[name];

  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`Missing runtime setting ${name}`);
  }

  return value;
}

function optionalString(environment: RuntimeEnvironment, name: string): string | null {
  const value = environment[name];

  if (typeof value !== 'string' || value.length === 0) {
    return null;
  }

  return value;
}

function serviceOrigin(value: unknown, name: string): URL {
  const decoded = Schema.decodeUnknownResult(ServiceOrigin)(value);

  if (decoded._tag === 'Failure') {
    throw new Error(`Invalid runtime setting ${name}`);
  }

  return decoded.success;
}

function resolveSandboxProvider(environment: RuntimeEnvironment): PluggableSandboxProvider {
  const raw = optionalString(environment, 'MECHANE_SANDBOX_PROVIDER');

  switch (raw) {
    case null:
    case 'cloudflare':
    case 'container':
    case 'host':
      return 'cloudflare';
    case 'docker':
    case 'modal':
    case 'tensorlake':
    case 'none':
      return raw;
    default:
      throw new Error('Invalid runtime setting MECHANE_SANDBOX_PROVIDER');
  }
}

function optionalRedacted(value: string | null): Redacted.Redacted | null {
  if (value === null) {
    return null;
  }

  return Redacted.make(value);
}

function resolveSandboxOrigin(environment: RuntimeEnvironment, provider: PluggableSandboxProvider): string {
  const rawOrigin = optionalString(environment, 'MECHANE_SANDBOX_ORIGIN');

  if (provider === 'cloudflare' || rawOrigin !== null) {
    return serviceOrigin(environment['MECHANE_SANDBOX_ORIGIN'], 'MECHANE_SANDBOX_ORIGIN').origin;
  }

  return DISABLED_SANDBOX_ORIGIN;
}

function resolveSandboxBearer(environment: RuntimeEnvironment, provider: PluggableSandboxProvider): Redacted.Redacted {
  if (provider === 'none') {
    const rawBearer = optionalString(environment, 'MECHANE_SANDBOX_SERVICE_KEY');

    return Redacted.make(rawBearer ?? DISABLED_SANDBOX_BEARER);
  }

  return Redacted.make(requiredEnvironment(environment, 'MECHANE_SANDBOX_SERVICE_KEY'));
}

function resolveTensorlakeSettings(environment: RuntimeEnvironment, provider: PluggableSandboxProvider) {
  const rawUrl = optionalString(environment, 'MECHANE_TENSORLAKE_API_URL');

  const baseUrl: string = (() => {
    if (rawUrl === null) {
      return DEFAULT_TENSORLAKE_API_URL;
    }

    return serviceOrigin(rawUrl, 'MECHANE_TENSORLAKE_API_URL').origin;
  })();

  const rawKey: string | null = (() => {
    if (provider === 'tensorlake') {
      return requiredEnvironment(environment, 'MECHANE_TENSORLAKE_API_KEY');
    }

    return optionalString(environment, 'MECHANE_TENSORLAKE_API_KEY');
  })();

  return { apiKey: optionalRedacted(rawKey), baseUrl };
}

function resolveModalSettings(environment: RuntimeEnvironment, provider: PluggableSandboxProvider) {
  const rawUrl = optionalString(environment, 'MECHANE_MODAL_BRIDGE_URL');

  const baseUrl: string | null = (() => {
    if (provider === 'modal' || rawUrl !== null) {
      return serviceOrigin(environment['MECHANE_MODAL_BRIDGE_URL'], 'MECHANE_MODAL_BRIDGE_URL').origin;
    }

    return null;
  })();

  const rawToken: string | null = (() => {
    if (provider === 'modal') {
      return requiredEnvironment(environment, 'MECHANE_MODAL_BRIDGE_TOKEN');
    }

    return optionalString(environment, 'MECHANE_MODAL_BRIDGE_TOKEN');
  })();

  return {
    baseUrl,
    bearerToken: optionalRedacted(rawToken),
    appName: optionalString(environment, 'MECHANE_MODAL_APP_NAME') ?? DEFAULT_MODAL_APP_NAME,
  };
}

function resolveWorkerIdleMs(environment: RuntimeEnvironment): number | null {
  const value = optionalString(environment, 'MECHANE_SANDBOX_WORKER_IDLE_MS');

  if (value === null) {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed < WORKER_IDLE_MIN_MS || parsed > WORKER_IDLE_MAX_MS) {
    throw new Error('Invalid runtime setting MECHANE_SANDBOX_WORKER_IDLE_MS');
  }

  return parsed;
}

const SandboxHostsVariable = Schema.fromJsonString(
  Schema.Array(PublicHostname).check(Schema.isMaxLength(ADDITIONAL_HOSTS_MAX_COUNT)),
).pipe(Schema.withDecodingDefaultKey(Effect.succeed('[]')));

const SandboxWebAccessVariable = Schema.Enum(SandboxWebAccess).pipe(
  Schema.withDecodingDefaultKey(Effect.succeed(SandboxWebAccess.Packages)),
);

const InstallationSandboxDefaults = Schema.Struct({
  [SANDBOX_VARIABLES.sandboxTools]: SandboxToolsVariable,
  [SANDBOX_VARIABLES.sandboxHosts]: SandboxHostsVariable,
  [SANDBOX_VARIABLES.sandboxWebAccess]: SandboxWebAccessVariable,
});

function loadSandboxConfiguration(environment: RuntimeEnvironment): SandboxRuntimeConfiguration {
  const provider = resolveSandboxProvider(environment);
  const containerImage = optionalString(environment, 'MECHANE_CONTAINER_IMAGE');

  const image = optionalString(environment, 'MECHANE_SANDBOX_IMAGE') ?? containerImage ?? DEFAULT_SANDBOX_IMAGE;
  const decodedDefaults = Schema.decodeUnknownResult(InstallationSandboxDefaults)(environment);

  if (decodedDefaults._tag === 'Failure') {
    throw new Error('Invalid runtime sandbox defaults');
  }

  const defaults = decodedDefaults.success;

  return {
    provider,
    origin: resolveSandboxOrigin(environment, provider),
    bearer: resolveSandboxBearer(environment, provider),
    image,
    guestImageDigest: Option.getOrNull(extractImageDigest({ image: Option.fromNullishOr(containerImage) })),
    additionalTools: defaults[SANDBOX_VARIABLES.sandboxTools],
    webAccess: defaults[SANDBOX_VARIABLES.sandboxWebAccess],
    additionalHosts: defaults[SANDBOX_VARIABLES.sandboxHosts],
    workerIdleMs: resolveWorkerIdleMs(environment),
    tensorlake: resolveTensorlakeSettings(environment, provider),
    modal: resolveModalSettings(environment, provider),
  };
}

function modelEndpoint(environment: RuntimeEnvironment): string {
  const value = requiredEnvironment(environment, 'MECHANE_MODEL_UPSTREAM_URL');
  const decoded = Schema.decodeUnknownResult(SecureOrigin)(value);

  if (decoded._tag === 'Failure') {
    throw new Error('Invalid runtime setting MECHANE_MODEL_UPSTREAM_URL');
  }

  const url = decoded.success;
  const hasCredentials = url.username !== '' || url.password !== '';

  if (hasCredentials || url.search !== '' || url.hash !== '') {
    throw new Error('Invalid runtime setting MECHANE_MODEL_UPSTREAM_URL');
  }

  return value.replace(/\/$/u, '');
}

function optionalInteger(environment: RuntimeEnvironment, name: string, defaultValue: number): number {
  const value = environment[name];

  if (value === undefined) {
    return defaultValue;
  }

  const parsed = Number(value);

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid runtime setting ${name}`);
  }

  return parsed;
}

function installedMachineLimit(environment: RuntimeEnvironment): number {
  const setting = 'MECHANE_MAX_MACHINES';
  const value = environment[setting];

  if (ZERO_MACHINE_LIMIT.has(value)) {
    return 0;
  }

  return optionalInteger(environment, setting, DEFAULT_MAX_MACHINES);
}

export function loadRuntimeConfiguration({
  environment = process.env,
}: { readonly environment?: RuntimeEnvironment } = {}): RuntimeConfiguration {
  const offers = Schema.decodeUnknownSync(OffersSchema)(
    JSON.parse(requiredEnvironment(environment, 'MECHANE_MODEL_OFFERS')),
  );

  assertDistinctModelIdentifiers(offers);

  const keyring = parseKeyring(environment);

  if (!Object.hasOwn(keyring.keys, keyring.current)) {
    throw new Error('Credential keyring lacks its current key');
  }

  for (const key of Record.values(keyring.keys)) {
    if (!SHA256_PATTERN.test(key.toLowerCase())) {
      throw new Error('Credential keyring contains an invalid key');
    }
  }

  const publicOrigin = serviceOrigin(environment['MECHANE_ORIGIN'], 'MECHANE_ORIGIN');
  const toolOrigin = toolOriginSetting(environment, publicOrigin);

  const githubApiOrigin = serviceOrigin(
    environment['MECHANE_GITHUB_API_ORIGIN'] ?? 'https://api.github.com',
    'MECHANE_GITHUB_API_ORIGIN',
  );

  return {
    databaseUrl: Redacted.make(runtimeDatabaseUrl(environment)),
    credentialKeyring: Redacted.make(keyring),
    maxConnections: optionalInteger(environment, 'MECHANE_DATABASE_MAX_CONNECTIONS', DEFAULT_MAX_CONNECTIONS),
    maxDailyAllowanceMicros: optionalInteger(
      environment,
      'MECHANE_MAX_DAILY_ALLOWANCE_MICROS',
      DEFAULT_DAILY_CAP_MICROS,
    ),
    maxMachines: installedMachineLimit(environment),
    managedMcp: readManagedMcpSettings(environment),
    publicOrigin: publicOrigin.origin,
    toolOrigin: toolOrigin.origin,
    managedGit: readManagedGitSettings(environment),
    managedWeb: readManagedWebSettings(environment),
    githubApiOrigin: githubApiOrigin.origin,
    model: { upstreamUrl: modelEndpoint(environment), credentials: gatewayCredentials(environment), offers },
    sandbox: loadSandboxConfiguration(environment),
  };
}

function parseKeyring(environment: RuntimeEnvironment): CredentialKeyring {
  try {
    return Schema.decodeUnknownSync(KeyringSchema)(
      JSON.parse(requiredEnvironment(environment, 'MECHANE_CREDENTIAL_KEYRING')),
    );
  } catch {
    throw new Error('Credential keyring configuration is invalid');
  }
}

function toolOriginSetting(environment: RuntimeEnvironment, publicOrigin: URL): URL {
  if (environment['MECHANE_TOOL_ORIGIN'] === undefined) {
    return publicOrigin;
  }

  const url = serviceOrigin(environment['MECHANE_TOOL_ORIGIN'], 'MECHANE_TOOL_ORIGIN');

  if (url.protocol !== OriginProtocol.Secure) {
    throw new Error('Invalid runtime setting MECHANE_TOOL_ORIGIN');
  }

  return url;
}
