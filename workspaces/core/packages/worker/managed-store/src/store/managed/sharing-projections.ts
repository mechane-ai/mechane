import { StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { Schema } from 'effect';
import { activeGrant, sharingNotFound } from './sharing-scope.ts';
import type { GrantReader } from './sharing-scope.ts';

type RunRequest = GrantReader & { readonly kind: 'routine' | 'deployment'; readonly id: string };

const Automation = Schema.Struct({
  kind: Schema.Literals(['routine', 'deployment']),
  id: StoredText,
  name: StoredText,
  status: Schema.Literals(['active', 'paused']),
  session_mode: Schema.Literals(['same_session', 'fresh_session']),
  interval_minutes: Schema.NullOr(Schema.Int),
  cron_expression: Schema.NullOr(StoredText),
  timezone: Schema.NullOr(StoredText),
  next_due_at: Schema.NullOr(StoredTimestamp),
  last_run_at: Schema.NullOr(StoredTimestamp),
});

const Receipt = Schema.Struct({
  id: StoredText,
  trigger: Schema.Literals(['manual', 'schedule']),
  status: Schema.Literals(['pending', 'admitted', 'cancelled', 'failed']),
  occurrence_id: Schema.NullOr(StoredText),
  session_id: Schema.NullOr(StoredText),
  scheduled_at: Schema.NullOr(StoredTimestamp),
  created_at: Schema.NullOr(StoredTimestamp),
});

type Grant = Awaited<ReturnType<typeof activeGrant>>;

async function routineRuns(context: StoreContext, grant: Grant, id: string) {
  const result = await context.client.query<{ readonly id: string | null }>(
    `SELECT r.routine_id,history.id,history.trigger,history.status,history.occurrence_id,history.session_id,
        history.scheduled_at,history.created_at
     FROM mechane.managed_routines r JOIN mechane.managed_sessions s
       ON (s.workspace_id,s.id,s.agent_id)=(r.workspace_id,r.session_id,r.agent_id)
     LEFT JOIN LATERAL (
       SELECT o.occurrence_id AS id,CASE WHEN o.manual THEN 'manual' ELSE 'schedule' END AS trigger,o.state AS status,
         o.occurrence_id,r.session_id,o.scheduled_at,o.created_at
       FROM mechane.managed_routine_occurrences o WHERE (o.workspace_id,o.routine_id)=(r.workspace_id,r.routine_id)
       ORDER BY o.created_at DESC NULLS LAST,o.occurrence_id DESC LIMIT 50
     ) history ON true
     WHERE r.workspace_id=$1 AND r.agent_id=$2 AND r.routine_id::text=$3 AND r.routine_id=ANY($4::uuid[])
       AND (s.creator_id=$5 OR $6::boolean) AND s.archived_at IS NULL AND s.status<>'terminated'
     ORDER BY history.created_at DESC NULLS LAST,history.id DESC`,
    [grant.workspaceId, grant.agentId, id, grant.routineIds, grant.principalId, grant.isAdmin],
  );

  return result.rows;
}

async function deploymentRuns(context: StoreContext, grant: Grant, id: string) {
  const result = await context.client.query<{ readonly id: string | null }>(
    `SELECT d.id AS deployment_id,history.id,history.trigger,history.status,history.occurrence_id,history.session_id,
        history.scheduled_at,history.created_at FROM mechane.managed_deployments d
     LEFT JOIN LATERAL (
       SELECT run.id,run.trigger_type AS trigger,CASE WHEN run.error IS NULL THEN 'admitted' ELSE 'failed' END AS status,
         NULL::text AS occurrence_id,session.id AS session_id,run.scheduled_at,run.created_at
       FROM mechane.managed_deployment_runs run LEFT JOIN mechane.managed_sessions session
         ON (session.workspace_id,session.id)=(run.workspace_id,run.session_id) AND (session.creator_id=$5 OR $6::boolean)
       WHERE (run.creator_id=$5 OR $6::boolean) AND (run.workspace_id,run.deployment_id,run.agent_id)=(d.workspace_id,d.id,d.agent_id)
       ORDER BY run.created_at DESC,run.id DESC LIMIT 50
     ) history ON true
     WHERE d.workspace_id=$1 AND d.agent_id=$2 AND d.id=$3 AND d.id=ANY($4::text[]) AND (d.creator_id=$5 OR $6::boolean) AND d.archived_at IS NULL
     ORDER BY history.created_at DESC,history.id DESC`,
    [grant.workspaceId, grant.agentId, id, grant.deploymentIds, grant.principalId, grant.isAdmin],
  );

  return result.rows;
}

export function createSharingProjections(context: StoreContext) {
  return {
    sharedAgent: (input: GrantReader) =>
      context.atomic(async (transaction) => {
        const grant = await activeGrant(transaction, input);

        return {
          agent_id: grant.agentId,
          name: grant.name,
          workspace_id: grant.workspaceId,
          grant_id: grant.grantId,
          expires_at: grant.expiresAt,
        };
      }),
    sharedAutomations: (input: GrantReader) =>
      context.atomic(async (transaction) => {
        const grant = await activeGrant(transaction, input);

        const result = await transaction.client.query(
          `SELECT 'routine' AS kind,r.routine_id::text AS id,r.name,CASE WHEN r.paused THEN 'paused' ELSE 'active' END AS status,
           'same_session' AS session_mode,r.interval_minutes,NULL::text AS cron_expression,NULL::text AS timezone,
           r.next_due_at,r.last_delivered_at AS last_run_at
         FROM mechane.managed_routines r JOIN mechane.managed_sessions s
           ON (s.workspace_id,s.id,s.agent_id)=(r.workspace_id,r.session_id,r.agent_id)
         WHERE r.workspace_id=$1 AND r.agent_id=$2 AND r.routine_id=ANY($3::uuid[]) AND (s.creator_id=$5 OR $6::boolean) AND s.archived_at IS NULL AND s.status<>'terminated'
         UNION ALL
         SELECT 'deployment',d.id,d.name,d.status,'fresh_session',NULL::int,d.schedule_expression,d.schedule_timezone,
           d.next_scheduled_at,d.last_run_at FROM mechane.managed_deployments d
         WHERE d.workspace_id=$1 AND d.agent_id=$2 AND d.id=ANY($4::text[]) AND (d.creator_id=$5 OR $6::boolean) AND d.archived_at IS NULL
         ORDER BY kind,id`,
          [grant.workspaceId, grant.agentId, grant.routineIds, grant.deploymentIds, grant.principalId, grant.isAdmin],
        );

        return { items: Schema.decodeUnknownSync(Schema.Array(Automation))(result.rows) };
      }),
    sharedRuns: (input: RunRequest) =>
      context.atomic(async (transaction) => {
        const grant = await activeGrant(transaction, input);
        const fetchRuns = { routine: routineRuns, deployment: deploymentRuns };
        const rows = await fetchRuns[input.kind](transaction, grant, input.id);

        if (rows.length === 0) {
          throw sharingNotFound();
        }

        return { items: Schema.decodeUnknownSync(Schema.Array(Receipt))(rows.filter((row) => row.id !== null)) };
      }),
  };
}
