import type { StoreContext } from '@mechane/authority-store';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import type { InstalledSession } from './installed-session.ts';

export type InstalledCandidate = InstalledSession & {
  readonly agentId: string;
  readonly workId: string;
  readonly revision: string;
  readonly canStart: boolean;
};

type CandidateWindow = {
  readonly maximumMachines: number;
  readonly maxRows: number;
  readonly provider: PluggableSandboxProvider;
};

// Each grant puts its workspace behind other waiters. A repeat startup can use only one spare slot.
export async function installedCandidates(context: StoreContext, input: CandidateWindow) {
  const result = await context.client.query<InstalledCandidate>(
    `WITH occupied AS (
       SELECT a.workspace_id,a.allocated_at,a.released_at,
              a.released_at IS NULL AND w.state='starting' AND w.installed_start_attempts>=3 AS retrying
         FROM mechane.managed_installed_allocations a
         LEFT JOIN mechane.managed_work w ON (a.work_id,a.lease_id)=(w.id,w.lease_id)
     ), capacity AS (
       SELECT workspace_id,max(allocated_at) AS last_grant,count(*) FILTER (WHERE released_at IS NULL) AS held
         FROM occupied GROUP BY workspace_id
     ), candidates AS (
       SELECT q.*,c.last_grant,CASE WHEN q.installed_observation='unknown'
                THEN q.installed_observed_at + interval '1 minute' END AS probe_after,
              (q.is_allowed AND coalesce(c.held,0)<q.machine_limit
               AND (SELECT count(*) FROM occupied WHERE released_at IS NULL)<$1
               AND (NOT q.is_repeat OR NOT EXISTS (SELECT 1 FROM occupied WHERE retrying))) AS can_start
         FROM mechane.installed_dispatch_admission q LEFT JOIN capacity c USING(workspace_id)
        WHERE q.eligible_at<=now() AND q.installed_observation IS DISTINCT FROM 'idle'
          AND NOT EXISTS (
            SELECT 1 FROM mechane.managed_installed_allocations a
             WHERE (a.workspace_id,a.session_id)=(q.workspace_id,q.session_id)
               AND (a.environment_id<>q.environment_id OR a.provider<>$3))
     )
     SELECT workspace_id AS "workspaceId",environment_id AS "environmentId",session_id AS "sessionId",
            agent_id AS "agentId",work_id AS "workId",revision,can_start AS "canStart"
       FROM candidates
      WHERE (probe_after IS NULL OR probe_after<=now())
        AND (can_start OR installed_observed_at IS NULL OR installed_observed_at<=now()-interval '1 minute')
      ORDER BY can_start DESC,CASE WHEN NOT can_start THEN installed_observed_at END NULLS FIRST,
               is_repeat,greatest(eligible_at,last_grant,probe_after),greatest(eligible_at,probe_after),work_id LIMIT $2`,
    [input.maximumMachines, input.maxRows, input.provider],
  );

  return result.rows;
}
