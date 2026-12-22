import { ManagedStoreError, StoredText } from '@mechane/authority-store';
import type { CredentialKeyring, ManagedDocument, ManagedScope, StoreContext } from '@mechane/authority-store';
import { ExoRunRefusal, ExoRunUnavailable } from '@mechane/protocol';
import type { ExoRunTier } from '@mechane/protocol';
import { Redacted, Schema } from 'effect';
import { createManagedAgentStore } from './agents.ts';
import { createManagedDeploymentStore } from './deployments.ts';
import type { InstallationRuntimeDefaults } from './environment-runtime.ts';
import { createManagedEnvironmentStore } from './environments.ts';
import type { BudgetModelValidator } from './session-create.ts';
import { credentialEndpoint } from './vault-credentials.ts';
import { createManagedVaultStore } from './vault-store.ts';

const ENVIRONMENT_NAME = 'exo-runs';
const VAULT_CREDENTIAL_LIMIT = 20;
const DEPLOYMENT_PROMPT = 'Start an exo run. Call the context tool first and follow it.';

type ExoRunAgent = {
  readonly definition: ManagedDocument;
  readonly normalizeModel: (value: unknown) => ManagedDocument;
};

type ExoRunValidators = {
  readonly allowedGitHostnames: ReadonlyArray<string>;
  readonly validatePinnedAgent: (agent: ManagedDocument) => void;
  readonly validateBudgetModels: BudgetModelValidator;
};

/** A sealed exo run request admitted by the owner's wake grant for the anchoring session. */
export type ExoRunStart = {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly occurrenceId: string;
  readonly runId: string;
  readonly tier: ExoRunTier;
  readonly agent: ExoRunAgent;
  readonly mcpUrl: string;
  readonly bearer: Redacted.Redacted;
  readonly budgetCents: number;
  readonly deadline: string | null;
  readonly requestDigest: string;
  readonly initialEvents: ReadonlyArray<ManagedDocument>;
  readonly environmentDefaults: InstallationRuntimeDefaults;
  readonly validators: ExoRunValidators;
};

export type StartInput = {
  readonly transaction: StoreContext;
  readonly keyring: CredentialKeyring;
  readonly input: ExoRunStart;
};

export type ScopedStart = StartInput & { readonly scope: ManagedScope };

type ReuseInput = ScopedStart & { readonly current: TierRow };
type CredentialInput = ScopedStart & { readonly vaultId: string };

const TierRow = Schema.Struct({
  deployment_id: StoredText,
  agent_id: StoredText,
  agent_version: Schema.Number,
  environment_id: StoredText,
  vault_id: StoredText,
  is_original_tier: Schema.Boolean,
  budget_cents: Schema.NullOr(StoredText),
  status: Schema.Literals(['active', 'paused']),
  session_status: Schema.NullOr(StoredText),
});

type TierRow = typeof TierRow.Type;

const EnvironmentRow = Schema.Struct({ environment_id: StoredText });
const CreatedRecord = Schema.Struct({ id: StoredText });
const AgentRecord = Schema.Struct({ id: StoredText, version: Schema.Number });

// The tier's latest run names its deployment. It is reused only while every resource it pins is still live.
async function readTier({ transaction, input }: StartInput): Promise<TierRow | undefined> {
  const result = await transaction.client.query(
    `SELECT d.id AS deployment_id,d.agent_id,d.agent_version,d.environment_id,d.vault_ids[1] AS vault_id,
            d.budget_cents::text AS budget_cents,d.status,s.status AS session_status,
            coalesce(s.configuration#>>'{vault_ids,0}'=v.id AND s.agent_id=d.agent_id
              AND s.environment_id=d.environment_id AND d.resources='[]'::jsonb,false) AS is_original_tier
       FROM mechane.exo_runs r
       JOIN mechane.managed_deployments d ON (d.workspace_id,d.id)=(r.workspace_id,r.deployment_id)
       JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(d.workspace_id,d.agent_id)
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(d.workspace_id,d.environment_id)
       JOIN mechane.managed_vaults v ON v.workspace_id=d.workspace_id AND v.id=d.vault_ids[1]
       LEFT JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
      WHERE r.workspace_id=$1 AND r.tier=$2 AND cardinality(d.vault_ids)=1 AND d.archived_at IS NULL
        AND a.archived_at IS NULL AND e.archived_at IS NULL AND v.archived_at IS NULL
      ORDER BY r.created_at DESC LIMIT 1 FOR UPDATE OF d`,
    [input.workspaceId, input.tier],
  );

  return Schema.decodeUnknownSync(Schema.Array(TierRow))(result.rows)[0];
}

async function ensureEnvironment({ transaction, input, scope }: ScopedStart): Promise<string> {
  const result = await transaction.client.query(
    `SELECT d.environment_id FROM mechane.exo_runs r
       JOIN mechane.managed_deployments d ON (d.workspace_id,d.id)=(r.workspace_id,r.deployment_id)
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(d.workspace_id,d.environment_id)
      WHERE r.workspace_id=$1 AND e.archived_at IS NULL ORDER BY r.created_at DESC LIMIT 1`,
    [input.workspaceId],
  );

  const [existing] = Schema.decodeUnknownSync(Schema.Array(EnvironmentRow))(result.rows);

  if (existing !== undefined) {
    return existing.environment_id;
  }

  // An installed environment allocates a computer only when a worker tool is requested, and a sealed run has none.
  const body = {
    name: ENVIRONMENT_NAME,
    config: { type: 'self_hosted', runtime: { mode: 'installed', networking: { additional_hosts: [] } } },
  };

  try {
    const created = await createManagedEnvironmentStore(transaction).create({
      scope,
      body,
      installationDefaults: input.environmentDefaults,
    });

    return Schema.decodeUnknownSync(CreatedRecord)(created).id;
  } catch (error) {
    if (error instanceof ManagedStoreError) {
      throw new ExoRunUnavailable({ type: ExoRunRefusal.EnvironmentUnavailable });
    }

    throw error;
  }
}

function deploymentBudget(budgetCents: number) {
  return { type: 'limit', max_list_cost: { amount: String(budgetCents), currency: 'USD' } };
}

async function provisionTier({ transaction, keyring, input, scope }: ScopedStart): Promise<string> {
  const name = `exo-${input.tier}`;
  const environmentId = await ensureEnvironment({ transaction, keyring, input, scope });
  const vault = await createManagedVaultStore(transaction, keyring).create(scope, { display_name: name });
  const agent = await createManagedAgentStore(transaction).create({ scope, ...input.agent });
  const pinned = Schema.decodeUnknownSync(AgentRecord)(agent);

  const deployment = await createManagedDeploymentStore(transaction, keyring).create({
    scope,
    ...input.validators,
    body: {
      name,
      agent: { type: 'agent', id: pinned.id, version: pinned.version },
      environment_id: environmentId,
      vault_ids: [vault.id],
      initial_events: [{ type: 'user.message', content: [{ type: 'text', text: DEPLOYMENT_PROMPT }] }],
      budget: deploymentBudget(input.budgetCents),
    },
  });

  await replaceBearer({ transaction, keyring, input, scope, vaultId: vault.id });

  return deployment.id;
}

async function reuseTier({ transaction, keyring, input, scope, current }: ReuseInput): Promise<string> {
  if (current.status === 'paused') {
    throw new ExoRunUnavailable({ type: ExoRunRefusal.Paused });
  }

  // Rotating the vault would cut off a running session's tool calls.
  if (current.session_status === 'running') {
    throw new ExoRunUnavailable({ type: ExoRunRefusal.Busy });
  }

  // A deployment edit must never redirect the run bearer or attach data outside the assignment.
  if (!current.is_original_tier) {
    return await provisionTier({ transaction, keyring, input, scope });
  }

  const agent = await createManagedAgentStore(transaction).update({ scope, id: current.agent_id, ...input.agent });
  const pinned = Schema.decodeUnknownSync(AgentRecord)(agent);
  const budget = String(input.budgetCents);

  if (pinned.version !== current.agent_version || current.budget_cents !== budget) {
    await createManagedDeploymentStore(transaction, keyring).update({
      scope,
      id: current.deployment_id,
      ...input.validators,
      body: {
        agent: { type: 'agent', id: pinned.id, version: pinned.version },
        budget: deploymentBudget(input.budgetCents),
      },
    });
  }

  await replaceBearer({ transaction, keyring, input, scope, vaultId: current.vault_id });

  return current.deployment_id;
}

// The tier's vault holds exactly one credential: the current run's bearer for the exo MCP server.
async function replaceBearer({ transaction, keyring, input, scope, vaultId }: CredentialInput): Promise<void> {
  const credentials = createManagedVaultStore(transaction, keyring).credentials;
  const serverUrl = credentialEndpoint(input.mcpUrl);
  const page = await credentials.list(scope, vaultId, { maxRows: VAULT_CREDENTIAL_LIMIT });
  const token = Redacted.value(input.bearer);

  for (const stale of page.data.filter((credential) => credential.auth.mcp_server_url !== serverUrl)) {
    await credentials.archive(scope, vaultId, stale.id);
  }

  const current = page.data.find((credential) => credential.auth.mcp_server_url === serverUrl);

  if (current === undefined) {
    await credentials.create(scope, vaultId, {
      display_name: 'exo run',
      auth: { type: 'static_bearer', mcp_server_url: serverUrl, token },
    });
  } else {
    await credentials.update({ scope, vaultId, id: current.id, body: { auth: { type: 'static_bearer', token } } });
  }

  // A resumed session still names the same vault. Commit the new bearer and its sole caller together.
  const bound = await transaction.client.query(
    `UPDATE mechane.managed_vault_credentials SET exo_occurrence_id=$4
       WHERE workspace_id=$1 AND vault_id=$2 AND mcp_server_url=$3 AND archived_at IS NULL`,
    [input.workspaceId, vaultId, serverUrl, input.occurrenceId],
  );

  if (bound.rowCount !== 1) {
    throw new ExoRunUnavailable({ type: ExoRunRefusal.EnvironmentUnavailable });
  }
}

/** Ensures the tier's deployment, agent and vault for this run, and returns the deployment to start. */
export async function prepareTier(start: ScopedStart): Promise<string> {
  const current = await readTier(start);

  if (current === undefined) {
    return await provisionTier(start);
  }

  return await reuseTier({ ...start, current });
}
