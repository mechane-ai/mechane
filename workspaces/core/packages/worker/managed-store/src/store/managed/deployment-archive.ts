import type { StoreContext } from '@mechane/authority-store';

type ArchiveTarget =
  | { readonly agentId: string; readonly deploymentId?: never }
  | { readonly deploymentId: string; readonly agentId?: never };

export async function archiveDeployments(
  context: StoreContext,
  workspaceId: string,
  target: ArchiveTarget,
): Promise<void> {
  await context.client.query(
    `WITH archived AS (
       UPDATE mechane.managed_deployments
          SET archived_at=now(),status='active',paused_reason=NULL,next_scheduled_at=NULL,updated_at=now()
        WHERE workspace_id=$1 AND (id=$2 OR agent_id=$3) AND archived_at IS NULL
        RETURNING id
     ), cancelled AS (
       UPDATE mechane.managed_deployment_dispatches
          SET state='cancelled',dispatch_id=NULL,dispatch_until=NULL
        WHERE workspace_id=$1 AND deployment_id IN (SELECT id FROM archived) AND state='pending'
     )
     DELETE FROM mechane.managed_deployment_git_tokens
      WHERE workspace_id=$1 AND deployment_id IN (SELECT id FROM archived)`,
    [workspaceId, target.deploymentId ?? null, target.agentId ?? null],
  );
}
