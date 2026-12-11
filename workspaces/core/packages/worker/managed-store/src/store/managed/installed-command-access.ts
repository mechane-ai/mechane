import {
  executionCredentialReferences,
  lockWorkspace,
  lockWorkspaceAuthority,
  ManagedStoreError,
  readWorkspaceCredentialValues,
  recordConfigurationAudit,
  requireCredentialReferences,
} from '@mechane/authority-store';
import type { CredentialKeyring, ExecutionAccess, ManagedScope, StoreContext } from '@mechane/authority-store';
import { ExecutionAccess as AccessSchema, RequestInvalid } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Order, Record, Schema } from 'effect';
import type { Redacted } from 'effect';
import { createHash } from 'node:crypto';
import { authorizeInstalledWork } from './installed-work-grant.ts';

type Target = { readonly scope: ManagedScope; readonly agentId: string; readonly granteePrincipalId: string };
type GrantRow = { readonly access: unknown };

type CommandEnvironment = {
  readonly variables: Readonly<Record<string, string>>;
  readonly secrets: Readonly<Record<string, Redacted.Redacted>>;
};

type WorkerAccess = { readonly workspaceId: string; readonly environment: CommandEnvironment };

function sortedRecord(entries: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const ordered: Record<string, string> = {};

  for (const key of Record.keys(entries).toSorted(Order.String)) {
    const value = entries[key];

    if (value !== undefined) {
      ordered[key] = value;
    }
  }

  return ordered;
}

/** Computes a deterministic SHA-256 digest over the canonical JSON encoding of an execution-access grant. */
export function computeExecutionAccessDigest(access: ExecutionAccess): string {
  const canonical = JSON.stringify({
    secrets: sortedRecord(access.secrets),
    variables: sortedRecord(access.variables),
  });

  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

async function authorizeTarget(context: StoreContext, { scope, agentId, granteePrincipalId }: Target) {
  if (scope.isAdmin) {
    await lockWorkspace({ client: context.client, workspaceId: scope.workspaceId });
  } else {
    await lockWorkspaceAuthority({ context, ...scope, isOwnerRequired: true });
  }

  const agentResult = await context.client.query<{ readonly archived_at: string | null }>(
    'SELECT archived_at FROM mechane.managed_agents WHERE workspace_id=$1 AND id=$2 FOR SHARE',
    [scope.workspaceId, agentId],
  );

  const agent = agentResult.rows[0];

  if (agent === undefined) {
    if (scope.isAdmin) {
      throw new ManagedStoreError(HttpStatusCode.NotFound, 'Agent not found');
    }

    throw new RequestInvalid({ reason: 'The agent and command grantee must belong to this workspace' });
  }

  const granteeResult = await context.client.query(
    `SELECT 1 FROM mechane.memberships WHERE workspace_id=$1 AND principal_id=$2
     UNION ALL
     SELECT 1 FROM mechane.managed_oidc_identities WHERE workspace_id=$1 AND principal_id=$2
     UNION ALL
     SELECT 1 FROM mechane.managed_installations WHERE workspace_id=$1 AND principal_id=$2
     LIMIT 1`,
    [scope.workspaceId, granteePrincipalId],
  );

  if (granteeResult.rows.length === 0) {
    throw new RequestInvalid({ reason: 'The agent and command grantee must belong to this workspace' });
  }

  return agent;
}

function readAccess(value: unknown): ExecutionAccess {
  const decoded = Schema.decodeUnknownResult(AccessSchema)(value);

  if (decoded._tag === 'Failure') {
    throw new RequestInvalid({ reason: 'Invalid command access configuration' });
  }

  return decoded.success;
}

function decodeWriteAccess(value: unknown): ExecutionAccess {
  const decoded = Schema.decodeUnknownResult(AccessSchema, { onExcessProperty: 'error' })(value);

  if (decoded._tag === 'Failure') {
    throw new RequestInvalid({ reason: 'Invalid command access configuration' });
  }

  return decoded.success;
}

export function createInstalledCommandAccess(context: StoreContext, keyring: CredentialKeyring) {
  return {
    get: (input: Target) =>
      context.atomic(async (transaction) => {
        await authorizeTarget(transaction, input);

        const result = await transaction.client.query<GrantRow>(
          'SELECT access FROM mechane.managed_command_grants WHERE workspace_id=$1 AND agent_id=$2 AND principal_id=$3',
          [input.scope.workspaceId, input.agentId, input.granteePrincipalId],
        );

        const grant = result.rows[0];

        if (grant === undefined) {
          return null;
        }

        return readAccess(grant.access);
      }),
    set: (input: Target & { readonly access: ExecutionAccess | null }) =>
      context.atomic(async (transaction) => {
        const { scope, agentId, granteePrincipalId } = input;
        const agent = await authorizeTarget(transaction, input);
        const target = [scope.workspaceId, agentId, granteePrincipalId];
        let action = 'managed-command-grant.saved';
        let saved = input.access;

        if (input.access === null) {
          action = 'managed-command-grant.removed';

          await transaction.client.query(
            'DELETE FROM mechane.managed_command_grants WHERE workspace_id=$1 AND agent_id=$2 AND principal_id=$3',
            target,
          );
        } else {
          if (agent.archived_at !== null) {
            throw new RequestInvalid({ reason: 'Archived agents cannot receive command grants' });
          }

          const access = decodeWriteAccess(input.access);

          await requireCredentialReferences({
            context: transaction,
            workspaceId: scope.workspaceId,
            references: executionCredentialReferences(access),
          });
          await transaction.client.query(
            `INSERT INTO mechane.managed_command_grants (workspace_id,agent_id,principal_id,access)
             VALUES($1,$2,$3,$4::jsonb) ON CONFLICT (workspace_id,agent_id,principal_id)
             DO UPDATE SET access=excluded.access`,
            [...target, JSON.stringify(access)],
          );

          saved = access;
        }

        await recordConfigurationAudit({
          context: transaction,
          workspaceId: scope.workspaceId,
          principalId: scope.principalId,
          credentialId: scope.apiKeyId ?? null,
          action,
          targetId: `${agentId}/${granteePrincipalId}`,
        });

        return saved;
      }),
    resolve: (input: { readonly sessionId: string; readonly token: string }): Promise<WorkerAccess> =>
      context.atomic(async (transaction) => {
        const allocation = await authorizeInstalledWork(transaction, { ...input, access: 'tool' });

        if (allocation === null) {
          throw new ManagedStoreError(
            HttpStatusCode.Forbidden,
            'The workspace or worker lease does not allow this sandbox command',
          );
        }

        const { workspaceId, agentId, sessionId } = allocation;

        const identity = {
          MECHANE_WORKSPACE_ID: workspaceId,
          MECHANE_AGENT_ID: agentId,
          MECHANE_SESSION_ID: sessionId,
        };

        const result = await transaction.client.query<GrantRow>(
          `SELECT g.access FROM mechane.managed_sessions s
           JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.runtime_id)=(s.workspace_id,s.agent_id,s.runtime_mech_id)
           JOIN mechane.managed_command_grants g ON (g.workspace_id,g.agent_id,g.principal_id)=(a.workspace_id,a.id,s.creator_id)
           WHERE s.workspace_id=$1 AND s.id=$2 AND s.child_runtime_mech_ids='{}'::jsonb
             AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
           FOR SHARE OF a,g`,
          [workspaceId, sessionId],
        );

        const row = result.rows[0];

        if (row === undefined) {
          return { workspaceId, environment: { variables: identity, secrets: {} } };
        }

        const access = readAccess(row.access);
        const secrets: Record<string, Redacted.Redacted> = {};

        const credentials = await readWorkspaceCredentialValues(transaction, keyring, {
          workspaceId,
          references: Record.values(access.secrets),
        });

        for (const [name, reference] of Record.toEntries(access.secrets)) {
          const secret = credentials.get(reference);

          if (secret === undefined) {
            throw new ManagedStoreError(HttpStatusCode.Conflict, 'A command credential is unavailable');
          }

          secrets[name] = secret;
        }

        return { workspaceId, environment: { variables: { ...access.variables, ...identity }, secrets } };
      }),
  };
}
