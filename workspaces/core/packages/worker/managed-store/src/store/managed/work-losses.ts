import type { StoreContext } from '@mechane/authority-store';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import type { WorkEnvironment } from './work-records.ts';

type EnvironmentLosses = WorkEnvironment & { readonly sessionId?: string };
type LossLookup = (EnvironmentLosses | { readonly installedOnly: true }) & { readonly maxRows: number };

type LostLease = WorkEnvironment & {
  readonly sessionId: string;
  readonly agentId: string;
  readonly isInstalled: boolean;
  readonly workId: string;
  readonly leaseId: string;
  readonly generation: number | null;
  readonly provider: PluggableSandboxProvider | null;
  readonly providerScope: string | null;
};

export function createWorkLossStore(context: StoreContext) {
  return {
    async pending(input: LossLookup) {
      const scope = 'installedOnly' in input ? null : input;

      const result = await context.client.query<LostLease>(
        `WITH due AS MATERIALIZED (
         SELECT w.id AS "workId",w.workspace_id AS "workspaceId",w.environment_id AS "environmentId",
             w.session_id AS "sessionId",s.agent_id AS "agentId",e.is_installed AS "isInstalled",
             w.lease_id AS "leaseId",a.generation::float8 AS generation,a.provider,a.provider_scope AS "providerScope"
         FROM mechane.managed_work w
         JOIN mechane.managed_sessions s ON s.id=w.session_id AND s.workspace_id=w.workspace_id
         JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(w.workspace_id,w.environment_id)
         LEFT JOIN mechane.managed_installed_allocations a
           ON (a.workspace_id,a.environment_id,a.session_id,a.work_id,a.lease_id)
            = (w.workspace_id,w.environment_id,w.session_id,w.id,w.lease_id)
         WHERE (($1::uuid IS NULL AND e.is_installed) OR
                 (w.workspace_id=$1 AND w.environment_id=$2 AND ($3::text IS NULL OR w.session_id=$3)))
           AND w.effects_exposed AND w.lease_id IS NOT NULL AND (w.stopped_at IS NOT NULL OR w.lease_until<=clock_timestamp())
           AND (w.loss_checked_at IS NULL OR w.loss_checked_at<=now()-interval '1 minute')
           AND (a.session_id IS NULL OR a.released_at IS NOT NULL)
         ORDER BY w.loss_checked_at NULLS FIRST,w.lease_until,w.id LIMIT $4 FOR UPDATE OF w SKIP LOCKED
        ), inspected AS (
          UPDATE mechane.managed_work w SET loss_checked_at=now() FROM due
           WHERE due."isInstalled" AND w.id=due."workId"
        )
        SELECT * FROM due`,
        [scope?.workspaceId, scope?.environmentId, scope?.sessionId, input.maxRows],
      );

      return result.rows;
    },
    async clear(input: LostLease): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_work SET effects_exposed=false, token_hash=NULL, lease_id=NULL, lease_until=NULL,
            polled_at=NULL, started_at=NULL, acknowledged_at=NULL,latest_heartbeat_at=NULL,
            state=CASE WHEN installation_owned OR stop_requested_at IS NOT NULL THEN 'stopped' ELSE 'queued' END,
            stopped_at=CASE WHEN installation_owned OR stop_requested_at IS NOT NULL THEN coalesce(stopped_at,now()) END
         WHERE id=$1 AND workspace_id=$2 AND session_id=$3 AND lease_id=$4 AND effects_exposed
           AND (stopped_at IS NOT NULL OR lease_until<=clock_timestamp())`,
        [input.workId, input.workspaceId, input.sessionId, input.leaseId],
      );
    },
  };
}
