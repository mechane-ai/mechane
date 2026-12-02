import { StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { ManagedScope, StoreContext } from '@mechane/authority-store';
import { Schema } from 'effect';
import { archiveDeployments } from './deployment-archive.ts';
import { computeJitterSeconds, nextCronOccurrence } from './deployment-schedule.ts';

export type DeploymentDispatchKey = {
  readonly workspaceId: string;
  readonly deploymentId: string;
  readonly scheduledAt: string;
};

export type DeploymentDelivery = {
  readonly scope: ManagedScope;
  readonly deploymentId: string;
  readonly agentId: string;
  readonly agentVersion: number;
  readonly scheduledAt: string;
  readonly dispatchId: string;
  readonly isWorkspaceSuspended: boolean;
};

const DueDeploymentRow = Schema.Struct({
  workspace_id: StoredText,
  id: StoredText,
  schedule_expression: StoredText,
  schedule_timezone: StoredText,
  next_scheduled_at: StoredTimestamp,
});

const PendingDispatchRow = Schema.Struct({
  workspace_id: StoredText,
  deployment_id: StoredText,
  scheduled_at: StoredTimestamp,
  wait_ms: Schema.Number,
});

const ClaimCandidateRow = Schema.Struct({
  creator_id: StoredText,
  agent_id: StoredText,
  agent_version: Schema.Number,
  status: Schema.Literals(['active', 'paused']),
  archived_at: Schema.NullOr(StoredTimestamp),
  role: Schema.NullOr(Schema.Literals(['owner', 'member'])),
  is_suspended: Schema.Boolean,
  has_active_agent: Schema.Boolean,
});

const LeaseRow = Schema.Struct({ dispatch_id: StoredText });

export function createManagedDeploymentDispatchStore(context: StoreContext) {
  return {
    reserve: (maxRows: number): Promise<ReadonlyArray<DeploymentDispatchKey>> =>
      context.atomic(async (transaction) => {
        const dueResult = await transaction.client.query(
          `SELECT d.workspace_id,d.id,d.schedule_expression,d.schedule_timezone,d.next_scheduled_at
             FROM mechane.managed_deployments d
            WHERE d.archived_at IS NULL
              AND d.status='active'
              AND d.schedule_expression IS NOT NULL
              AND d.schedule_timezone IS NOT NULL
              AND d.next_scheduled_at IS NOT NULL
              AND d.next_scheduled_at <= now()
            ORDER BY d.next_scheduled_at ASC,d.id ASC
            LIMIT $1
            FOR UPDATE OF d SKIP LOCKED`,
          [maxRows],
        );

        const dueRows = Schema.decodeUnknownSync(Schema.Array(DueDeploymentRow))(dueResult.rows);
        const reserved: Array<DeploymentDispatchKey> = [];

        for (const row of dueRows) {
          const scheduledAt = new Date(row.next_scheduled_at);
          const nextOccurrence = nextCronOccurrence(row.schedule_expression, row.schedule_timezone, scheduledAt);
          const jitterSeconds = computeJitterSeconds({ deploymentId: row.id, scheduledAt, nextOccurrence });

          const inserted = await transaction.client.query(
            `INSERT INTO mechane.managed_deployment_dispatches(workspace_id,deployment_id,scheduled_at,state,retry_at)
             VALUES($1,$2,$3,'pending',$3::timestamptz + make_interval(secs => $4))
             ON CONFLICT (workspace_id,deployment_id,scheduled_at) DO NOTHING
             RETURNING scheduled_at`,
            [row.workspace_id, row.id, row.next_scheduled_at, jitterSeconds],
          );

          await transaction.client.query(
            'UPDATE mechane.managed_deployments SET next_scheduled_at=$3 WHERE workspace_id=$1 AND id=$2',
            [row.workspace_id, row.id, nextOccurrence?.toISOString() ?? null],
          );

          if (inserted.rows.length > 0) {
            reserved.push({ workspaceId: row.workspace_id, deploymentId: row.id, scheduledAt: row.next_scheduled_at });
          }
        }

        return reserved;
      }),

    async pending(maxRows: number) {
      const result = await context.client.query(
        `SELECT workspace_id,deployment_id,scheduled_at,
                greatest(0,ceil(extract(epoch FROM (retry_at-now()))*1000))::integer AS wait_ms
           FROM mechane.managed_deployment_dispatches
          WHERE state='pending'
            AND retry_at < date_trunc('minute',now()) + interval '1 minute'
            AND (dispatch_id IS NULL OR dispatch_until<=now())
          ORDER BY retry_at ASC,scheduled_at ASC,deployment_id ASC
          LIMIT $1`,
        [maxRows],
      );

      const observedAt = Date.now();
      const rows = Schema.decodeUnknownSync(Schema.Array(PendingDispatchRow))(result.rows);

      return rows.map((row) => ({
        workspaceId: row.workspace_id,
        deploymentId: row.deployment_id,
        scheduledAt: row.scheduled_at,
        eligibleAtMs: observedAt + row.wait_ms,
      }));
    },

    claim: (key: DeploymentDispatchKey): Promise<DeploymentDelivery | undefined> =>
      context.atomic(async (transaction) => {
        const locked = await transaction.client.query(
          'SELECT id FROM mechane.managed_deployments WHERE workspace_id=$1 AND id=$2 FOR UPDATE SKIP LOCKED',
          [key.workspaceId, key.deploymentId],
        );

        if (locked.rows.length === 0) {
          return;
        }

        const candidateResult = await transaction.client.query(
          `SELECT d.creator_id,d.agent_id,d.agent_version,d.status,d.archived_at,m.role,
                  (a.id IS NOT NULL AND a.archived_at IS NULL) AS has_active_agent,
                  coalesce((w.policy->>'isSuspended')::boolean,false) AS is_suspended
             FROM mechane.managed_deployments d
             JOIN mechane.managed_deployment_dispatches q
               ON q.workspace_id=d.workspace_id AND q.deployment_id=d.id AND q.scheduled_at=$3
             JOIN mechane.workspaces w ON w.id=d.workspace_id
             LEFT JOIN mechane.managed_agents a ON a.workspace_id=d.workspace_id AND a.id=d.agent_id
             LEFT JOIN mechane.memberships m ON m.workspace_id=d.workspace_id AND m.principal_id=d.creator_id
            WHERE d.workspace_id=$1 AND d.id=$2 AND q.state='pending'`,
          [key.workspaceId, key.deploymentId, key.scheduledAt],
        );

        if (candidateResult.rows.length === 0) {
          return;
        }

        const candidate = Schema.decodeUnknownSync(ClaimCandidateRow)(candidateResult.rows[0]);

        if (!candidate.has_active_agent) {
          await archiveDeployments(transaction, key.workspaceId, { deploymentId: key.deploymentId });

          return;
        }

        const isInactiveDeployment = candidate.archived_at !== null || candidate.status !== 'active';
        const isMissingActiveMember = candidate.role === null && !candidate.is_suspended;

        if (isInactiveDeployment || isMissingActiveMember) {
          await transaction.client.query(
            `UPDATE mechane.managed_deployment_dispatches
                SET state='cancelled',dispatch_id=NULL,dispatch_until=NULL
              WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3 AND state='pending'`,
            [key.workspaceId, key.deploymentId, key.scheduledAt],
          );

          return;
        }

        const leaseResult = await transaction.client.query(
          `UPDATE mechane.managed_deployment_dispatches
              SET dispatch_id=gen_random_uuid(),dispatch_until=now()+interval '2 minutes'
            WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3
              AND state='pending'
              AND retry_at<=now() AND (dispatch_id IS NULL OR dispatch_until<=now())
            RETURNING dispatch_id`,
          [key.workspaceId, key.deploymentId, key.scheduledAt],
        );

        if (leaseResult.rows.length === 0) {
          return;
        }

        const lease = Schema.decodeUnknownSync(LeaseRow)(leaseResult.rows[0]);

        return {
          scope: {
            workspaceId: key.workspaceId,
            principalId: candidate.creator_id,
            isAdmin: candidate.role === 'owner',
          },
          deploymentId: key.deploymentId,
          agentId: candidate.agent_id,
          agentVersion: candidate.agent_version,
          scheduledAt: key.scheduledAt,
          dispatchId: lease.dispatch_id,
          isWorkspaceSuspended: candidate.is_suspended,
        };
      }),

    async complete(ticket: DeploymentDelivery): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_deployment_dispatches
            SET state='completed',dispatch_id=NULL,dispatch_until=NULL
          WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3
            AND dispatch_id=$4 AND state='pending'`,
        [ticket.scope.workspaceId, ticket.deploymentId, ticket.scheduledAt, ticket.dispatchId],
      );
    },

    async releaseForRetry(ticket: DeploymentDelivery): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_deployment_dispatches
            SET retry_at=now()+interval '1 minute',dispatch_id=NULL,dispatch_until=NULL
          WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3
            AND dispatch_id=$4 AND state='pending'`,
        [ticket.scope.workspaceId, ticket.deploymentId, ticket.scheduledAt, ticket.dispatchId],
      );
    },

    async cancel(ticket: DeploymentDelivery): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_deployment_dispatches
            SET state='cancelled',dispatch_id=NULL,dispatch_until=NULL
          WHERE workspace_id=$1 AND deployment_id=$2 AND scheduled_at=$3
            AND dispatch_id=$4 AND state='pending'`,
        [ticket.scope.workspaceId, ticket.deploymentId, ticket.scheduledAt, ticket.dispatchId],
      );
    },
  };
}
