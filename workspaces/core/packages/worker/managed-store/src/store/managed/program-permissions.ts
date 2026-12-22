import { lockWorkspace, recordConfigurationAudit } from '@mechane/authority-store';
import { KeyUnrecognized, ProgramAccess, RequestConflict } from '@mechane/protocol';
import { Option, Schema } from 'effect';
import { authorSession } from './program-access.ts';
import type { AuthorizedOperation, ProgramAgent, ProgramOperation } from './program-access.ts';
import { requireProgram, selectedRevision } from './program-revisions.ts';

export type OwnerProgram = ProgramAgent & { readonly name: string; readonly author?: never };
export type AuthorGrant = OwnerProgram & {
  readonly sessionId: string;
  readonly isEnabled: boolean;
  readonly canActivate: boolean;
};
export type ExecutionGrant = OwnerProgram & { readonly grantId: string; readonly isEnabled: boolean };
export type LiveRequest = Pick<OwnerProgram, 'workspaceId' | 'name'> & {
  readonly sessionId: string;
  readonly tokenHash: string;
  readonly runId: string;
  readonly inputDigest: string;
};

export async function access({ context, target }: ProgramOperation<OwnerProgram>) {
  const { workspaceId, agentId, name, principalId } = target;

  const authors = await context.client.query(
    `SELECT session_id,can_activate AS activate FROM mechane.program_authors
     WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND principal_id=$4 ORDER BY session_id`,
    [workspaceId, agentId, name, principalId],
  );

  const executions = await context.client.query(
    `SELECT p.grant_id,g.session_id FROM mechane.program_execution_grants p
     JOIN mechane.exo_wake_grants g ON (g.workspace_id,g.id)=(p.workspace_id,p.grant_id)
     WHERE p.workspace_id=$1 AND p.agent_id=$2 AND p.name=$3 AND g.issuer_id=$4
       AND (g.pairing_purpose IS NULL OR g.revoked_at IS NULL AND g.expires_at>clock_timestamp())
     ORDER BY p.grant_id`,
    [workspaceId, agentId, name, principalId],
  );

  return Schema.decodeUnknownSync(ProgramAccess)({
    agent_id: agentId,
    name,
    authors: authors.rows,
    executions: executions.rows,
  });
}

export async function configureAuthor({ context, target }: ProgramOperation<AuthorGrant>) {
  const { workspaceId, agentId, principalId, name, sessionId, canActivate, isEnabled } = target;
  const key = [workspaceId, agentId, name, sessionId, principalId];
  const audit = { ...target, context, targetId: `${agentId}/${name}/${sessionId}` };

  if (!isEnabled) {
    await context.client.query(
      `DELETE FROM mechane.program_authors WHERE workspace_id=$1 AND agent_id=$2 AND name=$3
       AND session_id=$4 AND principal_id=$5`,
      key,
    );
    await recordConfigurationAudit({ ...audit, action: 'program.author-revoked' });

    return;
  }

  const session = await authorSession({ context, target });

  if (session?.principalId !== principalId) {
    throw new RequestConflict({
      reason: 'Choose a dedicated author session you own with no other tools or scheduled work.',
    });
  }

  const saved = await context.client.query(
    `INSERT INTO mechane.program_authors AS p (workspace_id,agent_id,name,session_id,principal_id,can_activate)
     VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (workspace_id,session_id)
     DO UPDATE SET can_activate=EXCLUDED.can_activate
     WHERE (p.agent_id,p.name,p.principal_id)=($2,$3,$5)`,
    [...key, canActivate],
  );

  if (saved.rowCount !== 1) throw new RequestConflict({ reason: 'This session already edits another program.' });

  const action = (() => {
    if (canActivate) return 'program.author-with-activation';

    return 'program.author-edit-only';
  })();

  await recordConfigurationAudit({ ...audit, action });
}

export async function configureExecution({ context, target, personalOwnerId }: AuthorizedOperation<ExecutionGrant>) {
  const { workspaceId, agentId, principalId, name, grantId, isEnabled } = target;
  const key = [workspaceId, agentId, name, grantId];
  const audit = { ...target, context, targetId: `${agentId}/${name}/${grantId}` };

  if (!isEnabled) {
    await context.client.query(
      'DELETE FROM mechane.program_execution_grants WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND grant_id=$4',
      key,
    );
    await recordConfigurationAudit({ ...audit, action: 'program.execution-revoked' });

    return;
  }

  if (personalOwnerId !== principalId) {
    throw new RequestConflict({ reason: 'Enable exo program execution in your personal workspace.' });
  }

  const program = await requireProgram({ context, target });
  const revision = Option.getOrNull(program.activeRevision);

  if (revision === null) throw new RequestConflict({ reason: 'Activate a program before enabling execution.' });

  const candidate = await selectedRevision({ context, target: { ...target, revision } });

  if (!candidate.tested) {
    throw new RequestConflict({ reason: 'Test and activate this program before enabling execution.' });
  }

  // The runtime can lock the underlying grant and session but has only read access to the view.
  const grant = await context.client.query(
    `SELECT c.grant_id FROM mechane.exo_personal_message_grants c
     JOIN mechane.exo_wake_grants g ON g.id=c.grant_id
     JOIN mechane.managed_sessions s ON s.id=c.session_id
     WHERE c.workspace_id=$1 AND c.grant_id=$2 AND c.issuer_id=$3 AND c.agent_id=$4 AND c.agent_creator_id=c.issuer_id
       AND g.pairing_purpose IS NULL FOR SHARE OF g,s`,
    [workspaceId, grantId, principalId, agentId],
  );

  if (grant.rows.length === 0)
    throw new RequestConflict({ reason: 'Choose your own current message grant for this agent.' });

  await bindExecution({ context, target });
}

type ExecutionTarget = Omit<ExecutionGrant, 'isEnabled'>;

export async function bindExecution({ context, target }: ProgramOperation<ExecutionTarget>) {
  const { workspaceId, agentId, name, grantId } = target;

  await context.client.query(
    `INSERT INTO mechane.program_execution_grants(workspace_id,agent_id,name,grant_id)
     VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
    [workspaceId, agentId, name, grantId],
  );

  const targetId = `${agentId}/${name}/${grantId}`;

  await recordConfigurationAudit({ ...target, context, targetId, action: 'program.execution-enabled' });
}

type Binding = {
  readonly agentId: string;
  readonly principalId: string;
  readonly grantId: string;
  readonly activeRevision: string;
};

export async function execution({ context, target }: ProgramOperation<LiveRequest>) {
  const { workspaceId, sessionId, name, tokenHash } = target;

  // Pinning and configuration both take the workspace lock before any session or grant lock.
  await lockWorkspace({ client: context.client, workspaceId });

  const result = await context.client.query<Binding>(
    `SELECT b.agent_id AS "agentId",p.active_revision AS "activeRevision",b.grant_id AS "grantId",
            c.issuer_id AS "principalId"
     FROM mechane.program_execution_grants b JOIN mechane.programs p USING(workspace_id,agent_id,name)
     JOIN mechane.exo_personal_message_grants c USING(workspace_id,agent_id,grant_id)
     JOIN mechane.exo_wake_grants g ON g.id=c.grant_id
     JOIN mechane.managed_sessions s ON s.id=c.session_id
     JOIN mechane.managed_agents a ON a.id=c.agent_id
     WHERE b.workspace_id=$1 AND c.session_id=$2 AND b.name=$3 AND g.token_hash=$4
       AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
       AND (g.pairing_purpose IS NULL OR g.paired_program=b.name)
       AND c.agent_creator_id=c.issuer_id AND p.active_revision IS NOT NULL FOR SHARE OF g,s,a`,
    [workspaceId, sessionId, name, tokenHash],
  );

  const binding = result.rows[0];

  if (binding === undefined) throw new KeyUnrecognized({});

  return binding;
}
