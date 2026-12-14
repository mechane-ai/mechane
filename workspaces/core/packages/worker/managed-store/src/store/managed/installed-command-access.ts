import {
  createWorkspaceRecords,
  executionCredentialReferences,
  lockWorkspace,
  lockWorkspaceAuthority,
  ManagedStoreError,
  readWorkspaceCredentialValues,
  recordConfigurationAudit,
  requireCredentialReferences,
} from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext } from '@mechane/authority-store';
import { ExecutionAccess, KeyUnrecognized, RequestInvalid, RestrictedCommand } from '@mechane/protocol';
import { HttpStatusCode, RoutineOccurrenceId } from '@mechane/records';
import { hasDedicatedBash } from '@mechane/sandbox-wire';
import { Order, Record, Schema } from 'effect';
import type { Redacted } from 'effect';
import { createHash } from 'node:crypto';
import { authorizeInstalledWork } from './installed-work-grant.ts';

type Target = { readonly scope: ManagedScope; readonly agentId: string; readonly granteePrincipalId: string };
type GrantRow = { readonly access: unknown };
type SetAccess = Target & { readonly access: ExecutionAccess | null };
type WakeCommand = {
  readonly grantId: string;
  readonly commandDigest: string;
  readonly occurrenceId: string;
  readonly runId: string;
};
type ResolveAccess = {
  readonly wakeCommand?: WakeCommand | undefined;
  readonly sessionId: string;
  readonly token: string;
  readonly supportsRestrictedCommand?: boolean;
};
type SecretValues = Readonly<Record<string, Redacted.Redacted>>;
type RestrictedEnvironment = {
  readonly runId?: RoutineOccurrenceId;
  readonly script: string;
  readonly secrets: SecretValues;
};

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
    restrictedCommandRevoked: Schema.optionalKey(Schema.Literal(false)),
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

  const sorted = { sessionId: command.sessionId, script: command.script, secrets: sortedRecord(command.secrets) };

  if (command.exoWakeGrantId === undefined) {
    return sorted;
  }

  return { ...sorted, exoWakeGrantId: command.exoWakeGrantId };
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

  if (restrictedCommand.exoWakeGrantId !== undefined) {
    // Earlier decoders forbid this field on a live grant. They must refuse direct grants for ordinary Bash.
    return JSON.stringify({ variables, restrictedCommand, restrictedCommandRevoked: false });
  }

  // Without the ordinary secrets field, an older worker rejects this grant instead of allowing arbitrary commands.
  return JSON.stringify({ variables, restrictedCommand });
}

type SessionTarget = { readonly workspaceId: string; readonly sessionId: string };
type SessionRow = { readonly agent_id: string; readonly creator_id: string; readonly tools: unknown };

async function readRestrictedSession(context: StoreContext, target: SessionTarget) {
  const session = await context.client.query<SessionRow>(
    `SELECT s.agent_id,s.creator_id,s.configuration #> '{agent,tools}' AS tools
     FROM mechane.managed_sessions s
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.runtime_id)=(s.workspace_id,s.agent_id,s.runtime_mech_id)
     JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
     WHERE s.workspace_id=$1 AND s.id=$2 AND s.child_runtime_mech_ids='{}'::jsonb AND e.is_installed
       AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
     FOR SHARE OF s,a,e`,
    [target.workspaceId, target.sessionId],
  );

  return session.rows[0];
}

async function allowsDirectWake(context: StoreContext, workspaceId: string, session: SessionRow) {
  const policy = await createWorkspaceRecords(context).getRuntimePolicy({ workspaceId });

  return (
    policy !== null &&
    !policy.isSuspended &&
    policy.hasSandboxes &&
    policy.machines > 0 &&
    hasDedicatedBash(session.tools)
  );
}

async function requireRestrictedSession(context: StoreContext, target: Target, command: RestrictedCommand) {
  const { workspaceId } = target.scope;
  const session = await readRestrictedSession(context, { workspaceId, sessionId: command.sessionId });

  if (session?.agent_id !== target.agentId || session.creator_id !== target.granteePrincipalId) {
    throw new RequestInvalid({
      reason: 'A restricted command must target an active installed session of this agent and grantee',
    });
  }

  if (command.exoWakeGrantId !== undefined && !(await allowsDirectWake(context, workspaceId, session))) {
    throw new RequestInvalid({
      reason: 'Direct wakes require sandbox capacity and a dedicated session with only pre-approved Bash',
    });
  }
}

type WakeTarget = SessionTarget & { readonly grantId: string };

async function pinWakeCommand(context: StoreContext, target: Target, access: ExecutionAccess): Promise<void> {
  const { scope, agentId, granteePrincipalId } = target;
  const { restrictedCommand } = access;
  const grantId = restrictedCommand?.exoWakeGrantId;

  if (grantId === undefined || restrictedCommand === undefined) {
    return;
  }

  const digest = computeExecutionAccessDigest(access);
  const changed = await context.client.query(
    `UPDATE mechane.exo_wake_grants SET command_digest=$4,
       credential_revision=CASE WHEN command_digest IS NULL THEN gen_random_uuid() ELSE credential_revision END
     WHERE workspace_id=$1 AND session_id=$2 AND id=$3 AND revoked_at IS NULL AND expires_at>clock_timestamp()
       AND ((command_digest=$4 AND EXISTS (
         SELECT 1 FROM mechane.managed_command_grants c
         WHERE c.workspace_id=$1 AND c.agent_id=$5 AND c.principal_id=$6 AND c.access=$7::jsonb
       )) OR (command_digest IS NULL
         AND NOT EXISTS (SELECT 1 FROM mechane.exo_wake_occurrences WHERE grant_id=$3)))
     RETURNING id`,
    [
      scope.workspaceId,
      restrictedCommand.sessionId,
      grantId,
      digest,
      agentId,
      granteePrincipalId,
      encodeStoredAccess(access),
    ],
  );

  if (changed.rows.length === 0) {
    throw new RequestInvalid({ reason: 'Choose a fresh exo wake grant for this installed session and command.' });
  }
}

export async function readWakeCommandDigest(context: StoreContext, target: WakeTarget): Promise<string | null> {
  const { workspaceId, sessionId, grantId } = target;
  const result = await context.client.query<{ readonly command_digest: string | null }>(
    'SELECT command_digest FROM mechane.exo_wake_grants WHERE workspace_id=$1 AND session_id=$2 AND id=$3 FOR SHARE',
    [workspaceId, sessionId, grantId],
  );
  const grant = result.rows[0];

  if (grant === undefined) {
    throw new KeyUnrecognized({});
  }

  if (grant.command_digest === null) {
    return null;
  }

  const session = await readRestrictedSession(context, target);

  if (session === undefined || !(await allowsDirectWake(context, workspaceId, session))) {
    throw new KeyUnrecognized({});
  }

  const command = await context.client.query<GrantRow>(
    'SELECT access FROM mechane.managed_command_grants WHERE workspace_id=$1 AND agent_id=$2 AND principal_id=$3 FOR SHARE',
    [workspaceId, session.agent_id, session.creator_id],
  );
  const row = command.rows[0];
  const access = row === undefined ? null : readAccess(row.access);

  if (
    access?.restrictedCommand?.exoWakeGrantId !== grantId ||
    access.restrictedCommand.sessionId !== sessionId ||
    computeExecutionAccessDigest(access) !== grant.command_digest
  ) {
    throw new KeyUnrecognized({});
  }

  return grant.command_digest;
}

async function requireWakeCommand(context: StoreContext, target: WakeTarget, command: WakeCommand): Promise<void> {
  const result = await context.client.query(
    `SELECT o.id FROM mechane.exo_wake_grants g
     JOIN mechane.exo_wake_occurrences o ON o.grant_id=g.id AND o.command_digest=g.command_digest
     JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
     WHERE g.workspace_id=$1 AND g.session_id=$2 AND g.id=$3 AND o.id=$4 AND o.work_run_id=$5
       AND g.command_digest=$6 AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND m.role='owner'
     FOR SHARE OF g,o,m`,
    [target.workspaceId, target.sessionId, target.grantId, command.occurrenceId, command.runId, command.commandDigest],
  );

  if (result.rows.length === 0) {
    throw new ManagedStoreError(HttpStatusCode.Forbidden, 'The approved wake is no longer available');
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

        // The workspace lock serializes removal and replacement with renewal and reservation.
        await transaction.client.query(
          `UPDATE mechane.exo_wake_grants g SET revoked_at=clock_timestamp()
           FROM mechane.managed_command_grants c
           WHERE c.workspace_id=$1 AND c.agent_id=$2 AND c.principal_id=$3 AND g.workspace_id=c.workspace_id
             AND g.id=(c.access #>> '{restrictedCommand,exoWakeGrantId}')::uuid
             AND g.id IS DISTINCT FROM $4::uuid AND g.revoked_at IS NULL`,
          [...target, input.access?.restrictedCommand?.exoWakeGrantId ?? null],
        );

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
            await requireRestrictedSession(transaction, input, restrictedCommand);
            await pinWakeCommand(transaction, input, access);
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
             AND (g.access->>'restrictedCommandRevoked'='true'
               OR (a.runtime_id=s.runtime_mech_id AND s.child_runtime_mech_ids='{}'::jsonb))
             AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
           FOR SHARE OF s,a,g`,
          [workspaceId, sessionId],
        );

        const row = result.rows[0];

        const access = row === undefined ? null : readAccess(row.access);
        const { wakeCommand } = input;
        const grantId = access?.restrictedCommand?.exoWakeGrantId;

        if (wakeCommand !== undefined || grantId !== undefined) {
          if (
            wakeCommand === undefined ||
            grantId === undefined ||
            access === null ||
            wakeCommand.grantId !== grantId ||
            computeExecutionAccessDigest(access) !== wakeCommand.commandDigest
          ) {
            throw new ManagedStoreError(HttpStatusCode.Forbidden, 'A matching installed wake command is required');
          }

          await requireWakeCommand(transaction, { workspaceId, sessionId, grantId }, wakeCommand);
        }

        if (row === undefined) {
          return { workspaceId, environment: { variables: identity, secrets: {} } };
        }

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

        const command = { script: restrictedCommand.script, secrets };
        const selected =
          wakeCommand === undefined ? command : { ...command, runId: RoutineOccurrenceId.make(wakeCommand.runId) };

        return { workspaceId, environment: { variables, secrets: {}, restrictedCommand: selected } };
      }),
  };
}
