import { countHeldSandboxes, createWorkspaceRecords } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { readInstalledAllocationLease } from './installed-allocation-lease.ts';
import { expireUnstartedAllocation, installedDrainInventory } from './installed-drain.ts';
import type { InstalledAllocation, InstalledSession } from './installed-session.ts';

type PendingWorkInput = { readonly maxRows: number };
type QueueInput = InstalledSession & { readonly maximumMachines: number };
type QueueStatus = 'empty' | 'queued' | 'workspace_full' | 'installation_full' | 'disabled' | 'recovering';
type SessionWork = { readonly isWaiting: boolean; readonly isRecovering: boolean; readonly isHeld: boolean };

/** Observe the claim conditions without reserving capacity, extending a lease or dispatching work. */
async function readQueueStatus(context: StoreContext, input: QueueInput): Promise<QueueStatus> {
  const result = await context.client.query<SessionWork>(
    `SELECT EXISTS (
              SELECT 1 FROM mechane.managed_work w
              WHERE (w.workspace_id,w.environment_id,w.session_id)=(s.workspace_id,s.environment_id,s.id)
                AND w.stopped_at IS NULL AND NOT w.effects_exposed AND (w.lease_until IS NULL OR w.lease_until<=now())
                AND (w.state='queued' OR (w.state='starting' AND w.lease_until IS NOT NULL))
            ) AS "isWaiting",
            EXISTS (
              SELECT 1 FROM mechane.managed_work dirty
              WHERE (dirty.workspace_id,dirty.environment_id,dirty.session_id)=(s.workspace_id,s.environment_id,s.id)
                AND dirty.effects_exposed AND dirty.lease_id IS NOT NULL
                AND (dirty.stopped_at IS NOT NULL OR dirty.lease_until<=now())
            ) AS "isRecovering",
            (space.installed_dispatch_hold IS NOT NULL
              AND space.installed_dispatch_hold->>'allowed_session_id' IS DISTINCT FROM s.id) AS "isHeld"
       FROM mechane.managed_sessions s
       JOIN mechane.workspaces space ON space.id=s.workspace_id
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
      WHERE s.workspace_id=$1 AND s.environment_id=$2 AND s.id=$3
        AND e.is_installed AND s.archived_at IS NULL AND s.status<>'terminated'
        AND NOT EXISTS (
          SELECT 1 FROM mechane.managed_installed_allocations a
           WHERE a.workspace_id=s.workspace_id AND a.session_id=s.id AND a.released_at IS NULL)`,
    [input.workspaceId, input.environmentId, input.sessionId],
  );

  const work = result.rows[0];

  if (work?.isRecovering === true) {
    return 'recovering';
  }

  if (work?.isWaiting !== true) {
    return 'empty';
  }

  if (work.isHeld) {
    return 'disabled';
  }

  return await readQueueCapacity(context, input);
}

async function readQueueCapacity(context: StoreContext, input: QueueInput): Promise<QueueStatus> {
  const policy = await createWorkspaceRecords(context).getRuntimePolicy(input);

  if (
    policy === null ||
    policy.isSuspended ||
    !policy.hasSandboxes ||
    policy.machines === 0 ||
    input.maximumMachines === 0
  ) {
    return 'disabled';
  }

  const allocation = await countHeldSandboxes(context, input.workspaceId);

  if (allocation.workspace_machines >= policy.machines) {
    return 'workspace_full';
  }

  return allocation.held_machines >= input.maximumMachines ? 'installation_full' : 'queued';
}

export function createInstalledEnvironmentStore(context: StoreContext) {
  return {
    allocationLease: (session: InstalledSession) => readInstalledAllocationLease({ context, session }),
    queueStatus: (input: QueueInput) => readQueueStatus(context, input),
    expireUnstarted: (allocation: InstalledAllocation) => expireUnstartedAllocation(context, allocation),
    drainInventory: (input: PendingWorkInput) => installedDrainInventory(context, input),
    async pending({ maxRows }: PendingWorkInput): Promise<ReadonlyArray<InstalledSession>> {
      const result = await context.client.query<InstalledSession>(
        `WITH occupancy AS (
           SELECT workspace_id, count(*) AS machines
           FROM mechane.managed_installed_allocations WHERE released_at IS NULL
           GROUP BY workspace_id
         ), candidates AS (
           SELECT w.workspace_id, w.environment_id, w.session_id, w.created_at, w.id,
                  row_number() OVER (PARTITION BY w.workspace_id ORDER BY w.created_at,w.id) AS position
           FROM mechane.managed_work w JOIN mechane.workspaces space ON space.id=w.workspace_id
           JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(w.workspace_id,w.environment_id)
           JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(w.workspace_id,w.session_id)
           LEFT JOIN occupancy ON occupancy.workspace_id=w.workspace_id
           WHERE e.is_installed AND (
             (w.effects_exposed AND w.lease_id IS NOT NULL AND (w.stopped_at IS NOT NULL OR w.lease_until<=now())
               AND NOT EXISTS (SELECT 1 FROM mechane.managed_installed_allocations a
                 WHERE (a.work_id,a.lease_id)=(w.id,w.lease_id) AND a.release_started_at IS NOT NULL AND a.released_at IS NULL))
             OR (s.archived_at IS NULL AND s.status<>'terminated' AND w.state IN ('queued','starting') AND (w.lease_until IS NULL OR w.lease_until<=now())
               AND NOT coalesce((space.policy->>'isSuspended')::boolean,false)
               AND coalesce((space.policy->>'hasSandboxes')::boolean,true)
               AND (space.installed_dispatch_hold IS NULL OR space.installed_dispatch_hold->>'allowed_session_id'=w.session_id)
               AND coalesce(occupancy.machines,0)<coalesce((space.policy->>'machines')::int,1)
               AND NOT EXISTS (SELECT 1 FROM mechane.managed_installed_allocations a
                 WHERE (a.workspace_id,a.session_id)=(w.workspace_id,w.session_id) AND a.released_at IS NULL))))
         SELECT workspace_id AS "workspaceId", environment_id AS "environmentId", session_id AS "sessionId"
         FROM candidates ORDER BY position,created_at,id LIMIT $1`,
        [maxRows],
      );

      return result.rows;
    },
  };
}
