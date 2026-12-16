import { countHeldSandboxes, createWorkspaceRecords } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { installedCandidates } from './installed-admission.ts';
import { readInstalledAllocationLease } from './installed-allocation-lease.ts';
import { expireUnstartedAllocation, installedDrainInventory } from './installed-drain.ts';
import type { InstalledAllocation, InstalledSession } from './installed-session.ts';

type PendingWorkInput = { readonly maxRows: number };
type QueueInput = InstalledSession & { readonly maximumMachines: number };
type QueueStatus =
  | 'empty'
  | 'queued'
  | 'workspace_full'
  | 'installation_full'
  | 'dispatch_held'
  | 'disabled'
  | 'recovering';
type SessionWork = { readonly isWaiting: boolean; readonly isRecovering: boolean; readonly isHeld: boolean };

/** Observe the claim conditions without reserving capacity, extending a lease or dispatching work. */
async function readQueueStatus(context: StoreContext, input: QueueInput): Promise<QueueStatus> {
  const result = await context.client.query<SessionWork>(
    `SELECT EXISTS (
              SELECT 1 FROM mechane.installed_admission q
              WHERE (q.workspace_id,q.environment_id,q.session_id)=(s.workspace_id,s.environment_id,s.id)
                AND q.installed_observation IS DISTINCT FROM 'idle'
            ) AS "isWaiting",
            (EXISTS (
              SELECT 1 FROM mechane.managed_installed_allocations a
              WHERE (a.workspace_id,a.session_id)=(s.workspace_id,s.id) AND a.release_outcome='recovery_required'
            ) OR EXISTS (
              SELECT 1 FROM mechane.managed_work dirty
              WHERE (dirty.workspace_id,dirty.environment_id,dirty.session_id)=(s.workspace_id,s.environment_id,s.id)
                AND dirty.effects_exposed AND dirty.lease_id IS NOT NULL
                AND (dirty.stopped_at IS NOT NULL OR dirty.lease_until<=now())
            )) AS "isRecovering",
            NOT mechane.installed_dispatch_allowed(
              space.installed_dispatch_hold,space.installed_dispatch_recovery,s.id,s.installed_recovery_generation
            ) AS "isHeld"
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
    return 'dispatch_held';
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
    pending: (input: Parameters<typeof installedCandidates>[1]) => installedCandidates(context, input),
  };
}
