import { StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, SharingResourceNotFound } from '@mechane/protocol';
import { Schema } from 'effect';

export type SharingIdentityPolicy = {
  readonly administratorSubjects: ReadonlyArray<string>;
  readonly allowedSubjects: ReadonlyArray<string> | null;
};

export type GrantReader = { readonly tokenHash: string; readonly identityPolicy: SharingIdentityPolicy };

export type Selection = {
  readonly principalId: string;
  readonly workspaceId: string;
  readonly agentId: string;
  readonly routineIds: ReadonlyArray<string>;
  readonly deploymentIds: ReadonlyArray<string>;
};

const GrantScope = Schema.Struct({
  grantId: StoredText,
  principalId: StoredText,
  agentCreatorId: StoredText,
  workspaceId: StoredText,
  agentId: StoredText,
  name: StoredText,
  routineIds: Schema.Array(StoredText),
  deploymentIds: Schema.Array(StoredText),
  expiresAt: StoredTimestamp,
});

export function sharingNotFound() {
  return new SharingResourceNotFound();
}

// The owner mutation path takes the workspace lock before membership, agent, or grant locks.
export async function lockGrantWorkspace(
  context: StoreContext,
  credential: { readonly codeHash?: string; readonly tokenHash?: string },
) {
  await context.client.query(
    `SELECT w.id FROM mechane.workspaces w JOIN mechane.sharing_grants g ON g.workspace_id=w.id
     WHERE g.code_hash=$1 OR g.token_hash=$2 FOR SHARE OF w`,
    [credential.codeHash ?? null, credential.tokenHash ?? null],
  );
}

async function grantorAccess(context: StoreContext, principalId: string, policy: SharingIdentityPolicy) {
  const { rows } = await context.client.query<{ readonly subject: string }>(
    "SELECT subject FROM mechane.identities WHERE provider='github' AND principal_id=$1 FOR SHARE",
    [principalId],
  );

  const subjects = rows.map((row) => row.subject);
  const allowed = policy.allowedSubjects;

  if (!subjects.some((subject) => allowed === null || allowed.includes(subject))) {
    return;
  }

  return { isAdmin: subjects.some((subject) => policy.administratorSubjects.includes(subject)) };
}

export async function activeGrant(context: StoreContext, { tokenHash, identityPolicy }: GrantReader) {
  await lockGrantWorkspace(context, { tokenHash });

  const result = await context.client.query(
    `SELECT g.grant_id AS "grantId",g.workspace_id AS "workspaceId",g.agent_id AS "agentId",g.principal_id AS "principalId",a.creator_id AS "agentCreatorId",
      g.routine_ids AS "routineIds",g.deployment_ids AS "deploymentIds",g.expires_at AS "expiresAt",v.definition->>'name' AS name
     FROM mechane.sharing_grants g
     JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.principal_id)
     JOIN mechane.workspaces w ON w.id=g.workspace_id
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(g.workspace_id,g.agent_id)
     JOIN mechane.managed_agent_versions v ON (v.agent_id,v.version)=(a.id,a.version)
     WHERE g.token_hash=$1 AND g.expires_at>clock_timestamp() AND m.role='owner' AND a.archived_at IS NULL
       AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
     FOR SHARE OF g,m,w,a`,
    [tokenHash],
  );

  if (result.rows.length === 0) {
    throw new KeyUnrecognized();
  }

  const grant = Schema.decodeUnknownSync(GrantScope)(result.rows[0]);
  const authority = await grantorAccess(context, grant.principalId, identityPolicy);

  if (authority === undefined || (!authority.isAdmin && grant.principalId !== grant.agentCreatorId)) {
    throw new KeyUnrecognized();
  }

  return { ...grant, ...authority };
}

/** Lock the selected resources through the consent or exchange commit, including the session a routine advances. */
export async function canShareSelection(
  context: StoreContext,
  selection: Selection & { readonly identityPolicy: SharingIdentityPolicy },
) {
  const { workspaceId, principalId, agentId, routineIds, deploymentIds } = selection;
  const authority = await grantorAccess(context, principalId, selection.identityPolicy);

  if (authority === undefined) {
    return false;
  }

  const agent = await context.client.query(
    `SELECT a.id FROM mechane.managed_agents a JOIN mechane.workspaces w ON a.workspace_id=w.id
     WHERE a.workspace_id=$1 AND a.id=$2 AND (a.creator_id=$3 OR $4::boolean) AND a.archived_at IS NULL
     AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF a,w`,
    [workspaceId, agentId, principalId, authority.isAdmin],
  );

  if (agent.rows.length !== 1) {
    return false;
  }

  const routines = await context.client.query(
    `SELECT r.routine_id FROM mechane.managed_routines r JOIN mechane.managed_sessions s
       ON (s.workspace_id,s.id,s.agent_id)=(r.workspace_id,r.session_id,r.agent_id)
     WHERE r.workspace_id=$1 AND r.agent_id=$2 AND r.routine_id=ANY($3::uuid[])
       AND (s.creator_id=$4 OR $5::boolean) AND s.archived_at IS NULL AND s.status<>'terminated' FOR SHARE OF r,s`,
    [workspaceId, agentId, routineIds, principalId, authority.isAdmin],
  );

  const deployments = await context.client.query(
    `SELECT id FROM mechane.managed_deployments WHERE workspace_id=$1 AND agent_id=$2 AND id=ANY($3::text[])
      AND (creator_id=$4 OR $5::boolean) AND archived_at IS NULL FOR SHARE`,
    [workspaceId, agentId, deploymentIds, principalId, authority.isAdmin],
  );

  return routines.rows.length === routineIds.length && deployments.rows.length === deploymentIds.length;
}
