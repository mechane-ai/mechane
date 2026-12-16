import { SANDBOX_VARIABLES } from '@mechane/deployment';
import { Record } from 'effect';
import type { StackState } from './state.ts';
import type { Environment, LocalFixtures } from './types.ts';

const FIXTURE_MODEL = 'openai/gpt-6.1-sol';

const SANDBOX_PASSTHROUGH_VARIABLES: ReadonlySet<string> = new Set([
  SANDBOX_VARIABLES.sandboxTools,
  SANDBOX_VARIABLES.sandboxHosts,
  SANDBOX_VARIABLES.sandboxWebAccess,
  SANDBOX_VARIABLES.installationHosts,
  SANDBOX_VARIABLES.isBrowserSandboxDisabled,
]);

type SandboxEnvironmentOptions = { readonly inherited: Environment; readonly origin: URL; readonly bearer: string };

export function localSandboxVariables(input: SandboxEnvironmentOptions): Environment {
  const configured = Record.filter(input.inherited, (_value, name) => SANDBOX_PASSTHROUGH_VARIABLES.has(name));

  return {
    ...configured,
    MECHANE_ORIGIN: input.origin.origin,
    MECHANE_SANDBOX_PROVIDER: 'container',
    MECHANE_CONTAINER_APPLICATION_NAME: 'mechane-local-machines',
    MECHANE_SANDBOX_CONTAINER_NETWORK: 'direct',
    MECHANE_SANDBOX_SERVICE_KEY: input.bearer,
    MECHANE_RUNTIME_ORIGIN: input.origin.origin,
  };
}

export const FIXTURE_AUTH_RATE_LIMITS = {
  address: { requests: 1000, windowSeconds: 600 },
  deviceStart: { requests: 1000, windowSeconds: 600 },
  principal: { requests: 1000, windowSeconds: 60 },
  codeAttempt: { requests: 1000, windowSeconds: 600 },
} as const;

function fixtureModelSelection(): Environment {
  const rates = {
    inputMicrosPerMillionTokens: 1_000_000,
    outputMicrosPerMillionTokens: 4_000_000,
    cacheReadMicrosPerMillionTokens: 100_000,
    cacheWriteMicrosPerMillionTokens: 1_250_000,
  };

  const defaults = { contextWindowTokens: 32_768, maxOutputTokens: 1024, ...rates, listPrice: rates };

  const fastRates = { ...rates, inputMicrosPerMillionTokens: 2_000_000 };

  const offers = [
    { ...defaults, id: FIXTURE_MODEL, efforts: ['medium', 'high'], defaultEffort: 'medium' },
    { ...defaults, id: 'claude-haiku-5-5', aliases: ['claude-haiku-4-5'] },
    {
      ...defaults,
      id: 'claude-opus-5-5',
      protocol: 'anthropic-messages',
      efforts: ['high'],
      fastPricing: { ...fastRates, listPrice: { ...fastRates, cacheWriteOneHourMicrosPerMillionTokens: 4_000_000 } },
    },
  ];

  return { MECHANE_MODEL_OFFERS: JSON.stringify(offers.map((offer) => ({ ...offer, supportsImages: true }))) };
}

type ServerEnvironmentOptions = {
  readonly inherited: Environment;
  readonly origin: URL;
  readonly databaseUrl: string;
  readonly migrationUrl: string;
  readonly state: StackState;
  readonly fixtures: LocalFixtures | undefined;
};

export function serverEnvironment(input: ServerEnvironmentOptions): Environment {
  const deploymentEnvironment: Record<string, string> = {
    ...input.inherited,
    NODE_ENV: 'production',
    HOST: input.origin.hostname,
    PORT: input.origin.port,
    MECHANE_ORIGIN: input.origin.origin,
    MECHANE_DATABASE_URL: input.databaseUrl,
    MECHANE_MIGRATION_DATABASE_URL: input.migrationUrl,
    MECHANE_RUNTIME_DATABASE_ROLE: 'mechane_runtime',
    MECHANE_CREDENTIAL_KEYRING: input.state.secrets.credentialKeyring,
    MECHANE_BOOTSTRAP_WORKSPACE_ID: input.state.secrets.workspaceId,
    MECHANE_BOOTSTRAP_WORKSPACE_NAME: 'Softmax',
    MECHANE_SANDBOX_ORIGIN: input.inherited['MECHANE_SANDBOX_ORIGIN'] ?? 'http://127.0.0.1:1',
    MECHANE_SANDBOX_SERVICE_KEY: input.inherited['MECHANE_SANDBOX_SERVICE_KEY'] ?? input.state.secrets.sandboxKey,
  };

  if (input.fixtures === undefined) {
    return deploymentEnvironment;
  }

  const { github, model } = input.fixtures;
  const githubEnvironment = githubFixtureEnvironment({ github });
  const modelEnvironment = modelFixtureEnvironment({ model });

  return {
    ...deploymentEnvironment,
    ...githubEnvironment,
    ...modelEnvironment,
    MECHANE_AUTH_RATE_LIMITS: input.inherited['MECHANE_AUTH_RATE_LIMITS'] ?? JSON.stringify(FIXTURE_AUTH_RATE_LIMITS),
    MECHANE_NAMED_KEY_LIFETIME_SECONDS: input.inherited['MECHANE_NAMED_KEY_LIFETIME_SECONDS'] ?? '31536000',
  };
}

type GitHubFixtureEnvironmentInput = Pick<LocalFixtures, 'github'>;

function githubFixtureEnvironment({ github }: GitHubFixtureEnvironmentInput): Environment {
  if (github === undefined) {
    return {};
  }

  return {
    MECHANE_GITHUB_CLIENT_ID: github.clientId,
    MECHANE_GITHUB_CLIENT_SECRET: github.clientSecret,
    MECHANE_GITHUB_WEB_ORIGIN: github.origin.origin,
    MECHANE_GITHUB_API_ORIGIN: github.origin.origin,
    MECHANE_ALLOWED_IDENTITIES: JSON.stringify(
      [github.users.owner, github.users.member].map((user) => ({ provider: 'github', subject: String(user.id) })),
    ),
    MECHANE_ADMINISTRATOR_IDENTITIES: JSON.stringify([{ provider: 'github', subject: String(github.users.owner.id) }]),
  };
}

type ModelFixtureEnvironmentInput = Pick<LocalFixtures, 'model'>;

function modelFixtureEnvironment({ model }: ModelFixtureEnvironmentInput): Environment {
  if (model === undefined) {
    return {};
  }

  return {
    MECHANE_MODEL_UPSTREAM_URL: model.origin.href,
    MECHANE_MODEL_UPSTREAM_KEY: model.apiKey,
    ...fixtureModelSelection(),
  };
}
