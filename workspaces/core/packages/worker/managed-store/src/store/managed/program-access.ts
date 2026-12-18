import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { KeyUnrecognized, ProgramNotFound, TODOIST_PROGRAM_NAME } from '@mechane/protocol';
import { programSkill } from './exo-skill-access.ts';
import { createExoWakeStore } from './exo-wakes.ts';

type Author = { readonly sessionId: string; readonly expectedHeadRevision?: string };
export type ProgramAgent = WorkspaceActor & { readonly agentId: string };
export type ProgramTarget = ProgramAgent & { readonly name: string; readonly author?: Author };
export type LiveProgram = ProgramTarget & {
  readonly runId: string;
  readonly sourceId: string;
  readonly live: {
    readonly sessionId: string;
    readonly grantId: string;
    readonly credentialRevision: string;
    readonly occurrenceId: string;
  };
};

export type ProgramOperation<Target> = { readonly context: StoreContext; readonly target: Target };
export type ProgramSession = Pick<ProgramTarget, 'workspaceId' | 'agentId' | 'name'> & Pick<Author, 'sessionId'>;

export async function programAuthor({ context, target }: ProgramOperation<ProgramSession>) {
  const { workspaceId, agentId, sessionId, name } = target;
  if (name !== TODOIST_PROGRAM_NAME) return null;
  const skill = await programSkill(context, { workspaceId, sessionId, managedAgentId: agentId });
  if (skill === null) return null;

  const permission = await context.client.query(
    'SELECT 1 FROM mechane.programs WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND active_revision IS NOT NULL',
    [workspaceId, agentId, name],
  );
  if (permission.rows.length === 0) return null;

  return skill.principalId;
}

async function requireLiveProgram({ context, target }: ProgramOperation<LiveProgram>) {
  const { workspaceId, agentId, runId, live, principalId, sourceId } = target;
  if (target.name !== TODOIST_PROGRAM_NAME) throw new KeyUnrecognized({});
  const admission = { ...live, workspaceId, agentId, runId, commandDigest: null };

  await createExoWakeStore(context).withAdmission(admission, async () => {
    const skill = await programSkill(context, { workspaceId, ...live });

    if (skill?.principalId !== principalId || skill.agentId !== agentId || skill.sourceId !== sourceId) {
      throw new KeyUnrecognized({});
    }
  });
}

type ProgramScope = ProgramAgent | ProgramTarget | LiveProgram;
type AuthorizedInput<Target, Result> = ProgramOperation<Target> & {
  readonly operation: (input: ProgramOperation<Target>) => Promise<Result>;
};

export function authorized<Target extends ProgramScope, Result>({
  context,
  target,
  operation,
}: AuthorizedInput<Target, Result>): Promise<Result> {
  return context.atomic(async (transaction) => {
    const { workspaceId, principalId, agentId } = target;

    await lockWorkspaceAuthority({ context: transaction, workspaceId, principalId, isOwnerRequired: true });

    const agent = await transaction.client.query(
      `SELECT 1 FROM mechane.managed_agents
       WHERE workspace_id=$1 AND creator_id=$2 AND id=$3 AND archived_at IS NULL
       AND mechane.workspace_allows_worker_effect(workspace_id,false) FOR SHARE`,
      [workspaceId, principalId, agentId],
    );

    if (agent.rows.length === 0) throw new ProgramNotFound({});

    if ('author' in target) {
      const owner = await programAuthor({
        context: transaction,
        target: { ...target, sessionId: target.author.sessionId },
      });
      if (owner !== principalId) throw new ProgramNotFound({});
    }

    if ('live' in target) await requireLiveProgram({ context: transaction, target });

    return await operation({ context: transaction, target });
  });
}
