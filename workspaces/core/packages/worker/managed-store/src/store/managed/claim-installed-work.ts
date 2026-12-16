import { countHeldSandboxes, createWorkspaceRecords, managedId } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { reserveInstalledAllocation } from './installed-allocations.ts';
import { installedWorkCredential } from './installed-work-credential.ts';
import type { InstalledSigning } from './installed-work-credential.ts';
import type { WorkEnvironment } from './work-records.ts';

type InstalledClaim = WorkEnvironment &
  InstalledSigning & { readonly sessionId: string; readonly maximumMachines: number };

const STARTUP_TTL_SECONDS = 300;

async function canClaimInstalledWork(transaction: StoreContext, input: InstalledClaim) {
  await transaction.client.query("SELECT pg_advisory_xact_lock(hashtext('mechane-machine-capacity'))");

  const target = await transaction.client.query(
    `SELECT id FROM mechane.managed_environments WHERE workspace_id=$1 AND id=$2 AND is_installed
         AND mechane.workspace_allows_worker_effect(workspace_id,true,$3)`,
    [input.workspaceId, input.environmentId, input.sessionId],
  );

  if (target.rowCount !== 1) {
    return false;
  }

  const policy = await createWorkspaceRecords(transaction).getRuntimePolicy(input);

  if (policy === null) {
    return false;
  }

  const allocation = await countHeldSandboxes(transaction, input.workspaceId);

  return allocation.held_machines < input.maximumMachines && allocation.workspace_machines < policy.machines;
}

export async function claimInstalledWork(context: StoreContext, input: InstalledClaim) {
  return await context.atomic(async (transaction) => {
    if (!(await canClaimInstalledWork(transaction, input))) {
      return null;
    }

    const leaseId = managedId('lease');
    const secret = installedWorkCredential({ ...input, leaseId });

    const result = await transaction.client.query<{ readonly id: string }>(
      `UPDATE mechane.managed_work w SET state='starting',installation_owned=true,token_hash=$4,lease_id=$6,
         polled_at=now(),acknowledged_at=now(),started_at=NULL,latest_heartbeat_at=NULL,
         lease_until=clock_timestamp()+$5*interval '1 second'
       WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3
         AND EXISTS (
           SELECT 1 FROM mechane.managed_sessions s WHERE s.workspace_id=w.workspace_id AND s.id=w.session_id
             AND s.environment_id=w.environment_id AND s.status<>'terminated' AND s.archived_at IS NULL)
         AND stopped_at IS NULL AND NOT effects_exposed AND (lease_until IS NULL OR lease_until<=clock_timestamp())
         AND (state='queued' OR (state='starting' AND lease_until IS NOT NULL))
         AND NOT EXISTS (
           SELECT 1 FROM mechane.managed_work dirty WHERE dirty.workspace_id=w.workspace_id
             AND dirty.session_id=w.session_id AND dirty.effects_exposed
             AND (dirty.stopped_at IS NOT NULL OR dirty.lease_until<=clock_timestamp()))
         AND NOT EXISTS (
           SELECT 1 FROM mechane.managed_installed_allocations a
           WHERE a.workspace_id=w.workspace_id AND a.session_id=w.session_id AND a.released_at IS NULL)
       RETURNING id`,
      [input.workspaceId, input.environmentId, input.sessionId, secret.digest, STARTUP_TTL_SECONDS, leaseId],
    );

    const claim = result.rows[0];

    if (claim === undefined) {
      return null;
    }

    const generation = await reserveInstalledAllocation(transaction, { ...input, workId: claim.id, leaseId });

    return { workId: claim.id, workSecret: secret.secret, generation };
  });
}
