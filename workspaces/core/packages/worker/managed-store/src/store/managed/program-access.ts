import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { ProgramNotFound } from '@mechane/protocol';

type Author = { readonly sessionId: string; readonly expectedHeadRevision?: string };
export type ProgramAgent = WorkspaceActor & { readonly agentId: string };
export type ProgramTarget = ProgramAgent & { readonly name: string; readonly author?: Author };
export type ProgramOperation<Target> = { readonly context: StoreContext; readonly target: Target };
export type ProgramSession = Pick<ProgramAgent, 'workspaceId' | 'agentId'> & Pick<Author, 'sessionId'>;
type SessionOwner = { readonly principalId: string };
type Permission = SessionOwner & { readonly name: string; readonly canActivate: boolean };

export async function authorSession({ context, target }: ProgramOperation<ProgramSession>) {
  const result = await context.client.query<SessionOwner>(
    `SELECT s.creator_id AS "principalId" FROM mechane.managed_sessions s
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.runtime_id,a.creator_id)=
       (s.workspace_id,s.agent_id,s.runtime_mech_id,s.creator_id)
     JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(s.workspace_id,s.creator_id)
     WHERE s.workspace_id=$1 AND s.agent_id=$2 AND s.id=$3 AND m.role='owner'
       AND a.archived_at IS NULL AND s.archived_at IS NULL AND s.status<>'terminated'
       AND s.deployment_id IS NULL AND s.oidc_issuer IS NULL AND s.child_runtime_mech_ids='{}'::jsonb
       AND s.configuration #> '{agent,tools}'='[]'::jsonb
       AND s.configuration #> '{agent,mcp_servers}'='[]'::jsonb
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_wake_grants WHERE session_id=s.id)
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_import_sessions WHERE session_id=s.id)
       AND NOT EXISTS (SELECT 1 FROM mechane.managed_routines WHERE session_id=s.id)
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_runs WHERE session_id=s.id)
       AND mechane.workspace_allows_worker_effect(s.workspace_id,false) FOR SHARE OF s,a,m`,
    [target.workspaceId, target.agentId, target.sessionId],
  );

  return result.rows[0];
}

export async function programAuthor({ context, target }: ProgramOperation<ProgramSession>) {
  const { workspaceId, agentId, sessionId } = target;

  const result = await context.client.query<Permission>(
    `SELECT name,principal_id AS "principalId",can_activate AS "canActivate"
     FROM mechane.program_authors WHERE workspace_id=$1 AND agent_id=$2 AND session_id=$3 FOR SHARE`,
    [workspaceId, agentId, sessionId],
  );

  const permission = result.rows[0];

  if (permission === undefined) return null;

  const session = await authorSession({ context, target });

  if (session?.principalId !== permission.principalId) return null;

  return permission;
}

export type AuthorizedOperation<Target> = ProgramOperation<Target> & { readonly personalOwnerId: string | null };

type AuthorizedInput<Target, Result> = ProgramOperation<Target> & {
  readonly operation: (input: AuthorizedOperation<Target>) => Promise<Result>;
  readonly authorAccess?: 'edit' | 'activate';
};

export function authorized<Target extends ProgramAgent | ProgramTarget, Result>({
  context,
  target,
  operation,
  authorAccess,
}: AuthorizedInput<Target, Result>): Promise<Result> {
  return context.atomic(async (transaction) => {
    const { workspaceId, principalId, agentId } = target;

    const authority = await lockWorkspaceAuthority({
      context: transaction,
      workspaceId,
      principalId,
      isOwnerRequired: true,
    });

    const agent = await transaction.client.query(
      `SELECT 1 FROM mechane.managed_agents
       WHERE workspace_id=$1 AND creator_id=$2 AND id=$3 AND archived_at IS NULL
       AND mechane.workspace_allows_worker_effect(workspace_id,false) FOR SHARE`,
      [workspaceId, principalId, agentId],
    );

    if (agent.rows.length === 0) throw new ProgramNotFound({});

    if ('author' in target) {
      if (authorAccess === undefined) throw new ProgramNotFound({});

      const permission = await programAuthor({
        context: transaction,
        target: { ...target, sessionId: target.author.sessionId },
      });

      if (permission?.principalId !== principalId || permission.name !== target.name) throw new ProgramNotFound({});

      if (authorAccess === 'activate' && !permission.canActivate) throw new ProgramNotFound({});
    }

    return await operation({ context: transaction, target, personalOwnerId: authority.personal_owner_id });
  });
}
