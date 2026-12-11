import {
  executionCredentialReferences,
  lockWorkspace,
  lockWorkspaceAuthority,
  ManagedStoreError,
  readWorkspaceCredentialValues,
  recordConfigurationAudit,
  requireCredentialReferences,
} from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext } from '@mechane/authority-store';
import { ExecutionAccess, RequestInvalid, RestrictedCommand } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Order, Record, Schema } from 'effect';
import type { Redacted } from 'effect';
import { createHash } from 'node:crypto';
import { authorizeInstalledWork } from './installed-work-grant.ts';

type Target = { readonly scope: ManagedScope; readonly agentId: string; readonly granteePrincipalId: string };
type GrantRow = { readonly access: unknown };
type SetAccess = Target & { readonly access: ExecutionAccess | null };
type ResolveAccess = {
  readonly sessionId: string;
  readonly token: string;
  readonly supportsRestrictedCommand?: boolean;
};
type SecretValues = Readonly<Record<string, Redacted.Redacted>>;
type RestrictedEnvironment = { readonly script: string; readonly secrets: SecretValues };

type CommandEnvironment = {
  readonly variables: Readonly<Record<string, string>>;
  readonly secrets: SecretValues;
  readonly restrictedCommand?: RestrictedEnvironment;
};

type WorkerAccess = { readonly workspaceId: string; readonly environment: CommandEnvironment };

const RevokedRestrictedGrant = Schema.Struct({ restrictedCommandRevoked: Schema.Literal(true) });

const StoredGrant = Schema.Union([
  RevokedRestrictedGrant,
  Schema.Struct({
    restrictedCommandRevoked: Schema.optionalKey(Schema.Never),
    variables: ExecutionAccess.to.fields.variables,
    secrets: ExecutionAccess.to.fields.secrets,
    restrictedCommand: Schema.optionalKey(Schema.Never),
  }),
  Schema.Struct({
    restrictedCommandRevoked: Schema.optionalKey(Schema.Never),
    variables: ExecutionAccess.to.fields.variables,
    secrets: Schema.optionalKey(Schema.Never),
    restrictedCommand: Schema.toType(RestrictedCommand),
  }),
]);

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
  const { restrictedCommand } = access;
  const canonical = JSON.stringify({
    restrictedCommand: restrictedCommandForDigest(restrictedCommand),
    secrets: sortedRecord(access.secrets),
    variables: sortedRecord(access.variables),
  });

  return `sha256:${createHash('sha256').update(canonical).digest('hex')}`;
}

function restrictedCommandForDigest(command: RestrictedCommand | undefined): RestrictedCommand | undefined {
  if (command === undefined) {
    return undefined;
  }

  return { sessionId: command.sessionId, script: command.script, secrets: sortedRecord(command.secrets) };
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

function readAccess(value: unknown): ExecutionAccess | null {
  const decoded = Schema.decodeUnknownResult(StoredGrant)(value);

  if (decoded._tag === 'Failure') {
    throw new RequestInvalid({ reason: 'Invalid command access configuration' });
  }

  const access = decoded.success;

  if (access.restrictedCommandRevoked === true) {
    return null;
  }

  if (access.restrictedCommand === undefined) {
    return { variables: access.variables, secrets: access.secrets };
  }

  return { variables: access.variables, secrets: {}, restrictedCommand: access.restrictedCommand };
}

function encodeStoredAccess({ variables, secrets, restrictedCommand }: ExecutionAccess): string {
  if (restrictedCommand === undefined) {
    return JSON.stringify({ variables, secrets });
  }

  // Without the ordinary secrets field, an older worker rejects this grant instead of allowing arbitrary commands.
  return JSON.stringify({ variables, restrictedCommand });
}

type RestrictedTarget = Target & { readonly sessionId: string };

async function requireRestrictedSession(context: StoreContext, target: RestrictedTarget): Promise<void> {
  const { scope, agentId, granteePrincipalId, sessionId } = target;
  const session = await context.client.query(
    `SELECT 1 FROM mechane.managed_sessions s
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.runtime_id)=(s.workspace_id,s.agent_id,s.runtime_mech_id)
     JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
     WHERE s.workspace_id=$1 AND s.id=$2 AND s.agent_id=$3 AND s.creator_id=$4
       AND s.child_runtime_mech_ids='{}'::jsonb AND e.is_installed
       AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
     FOR SHARE OF s,e`,
    [scope.workspaceId, sessionId, agentId, granteePrincipalId],
  );

  if (session.rows.length === 0) {
    throw new RequestInvalid({
      reason: 'A restricted command must target an active installed session of this agent and grantee',
    });
  }
}

type CommandSecrets = {
  readonly context: StoreContext;
  readonly keyring: CredentialKeyring;
  readonly workspaceId: string;
  readonly references: Readonly<Record<string, string>>;
};

async function commandSecrets({ context, keyring, workspaceId, references }: CommandSecrets): Promise<SecretValues> {
  const names = Record.values(references);
  const credentials = await readWorkspaceCredentialValues(context, keyring, { workspaceId, references: names });
  const secrets: Record<string, Redacted.Redacted> = {};

  for (const [name, reference] of Record.toEntries(references)) {
    const secret = credentials.get(reference);

    if (secret === undefined) {
      throw new ManagedStoreError(HttpStatusCode.Conflict, 'A command credential is unavailable');
    }

    secrets[name] = secret;
  }

  return secrets;
}

function decodeWriteAccess(value: unknown): ExecutionAccess {
  const decoded = Schema.decodeUnknownResult(Schema.toType(ExecutionAccess), { onExcessProperty: 'error' })(value);

  if (decoded._tag === 'Failure') {
    throw new RequestInvalid({ reason: 'Invalid command access configuration' });
  }

  return decoded.success;
}

async function revokeAccess(context: StoreContext, { scope, agentId, granteePrincipalId }: Target): Promise<void> {
  const target = [scope.workspaceId, agentId, granteePrincipalId];
  const revoked = RevokedRestrictedGrant.make({ restrictedCommandRevoked: true });
  const retained = await context.client.query(
    `UPDATE mechane.managed_command_grants SET access=$4::jsonb
     WHERE workspace_id=$1 AND agent_id=$2 AND principal_id=$3
       AND (access ? 'restrictedCommand' OR access ? 'restrictedCommandRevoked')
     RETURNING 1`,
    [...target, JSON.stringify(revoked)],
  );

  if (retained.rows.length > 0) {
    return;
  }

  await context.client.query(
    'DELETE FROM mechane.managed_command_grants WHERE workspace_id=$1 AND agent_id=$2 AND principal_id=$3',
    target,
  );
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
    set: (input: SetAccess) =>
      context.atomic(async (transaction) => {
        const { scope, agentId, granteePrincipalId } = input;
        const agent = await authorizeTarget(transaction, input);
        const target = [scope.workspaceId, agentId, granteePrincipalId];
        let action = 'managed-command-grant.saved';
        let saved = input.access;

        if (input.access === null) {
          action = 'managed-command-grant.removed';

          await revokeAccess(transaction, input);
        } else {
          if (agent.archived_at !== null) {
            throw new RequestInvalid({ reason: 'Archived agents cannot receive command grants' });
          }

          const access = decodeWriteAccess(input.access);
          const { restrictedCommand } = access;

          if (restrictedCommand !== undefined) {
            await requireRestrictedSession(transaction, { ...input, sessionId: restrictedCommand.sessionId });
          }

          await requireCredentialReferences({
            context: transaction,
            workspaceId: scope.workspaceId,
            references: executionCredentialReferences(access),
          });
          await transaction.client.query(
            `INSERT INTO mechane.managed_command_grants (workspace_id,agent_id,principal_id,access)
             VALUES($1,$2,$3,$4::jsonb) ON CONFLICT (workspace_id,agent_id,principal_id)
             DO UPDATE SET access=excluded.access`,
            [...target, encodeStoredAccess(access)],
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
    resolve: (input: ResolveAccess): Promise<WorkerAccess> =>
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
           JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(s.workspace_id,s.agent_id)
           JOIN mechane.managed_command_grants g ON (g.workspace_id,g.agent_id,g.principal_id)=(a.workspace_id,a.id,s.creator_id)
           WHERE s.workspace_id=$1 AND s.id=$2
             AND (g.access ? 'restrictedCommandRevoked'
               OR (a.runtime_id=s.runtime_mech_id AND s.child_runtime_mech_ids='{}'::jsonb))
             AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
           FOR SHARE OF s,a,g`,
          [workspaceId, sessionId],
        );

        const row = result.rows[0];

        if (row === undefined) {
          return { workspaceId, environment: { variables: identity, secrets: {} } };
        }

        const access = readAccess(row.access);

        if (access === null) {
          throw new ManagedStoreError(HttpStatusCode.Forbidden, 'Restricted command access was revoked');
        }

        const variables = { ...access.variables, ...identity };
        const { restrictedCommand } = access;

        if (restrictedCommand === undefined) {
          const secrets = await commandSecrets({
            context: transaction,
            keyring,
            workspaceId,
            references: access.secrets,
          });

          return { workspaceId, environment: { variables, secrets } };
        }

        if (input.supportsRestrictedCommand !== true || sessionId !== restrictedCommand.sessionId) {
          throw new ManagedStoreError(HttpStatusCode.Forbidden, 'This command requires a restricted session');
        }

        const secrets = await commandSecrets({
          context: transaction,
          keyring,
          workspaceId,
          references: restrictedCommand.secrets,
        });

        return {
          workspaceId,
          environment: { variables, secrets: {}, restrictedCommand: { script: restrictedCommand.script, secrets } },
        };
      }),
  };
}
