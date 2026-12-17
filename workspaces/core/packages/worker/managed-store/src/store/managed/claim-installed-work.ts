import { managedId } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import { installedCandidates } from './installed-admission.ts';
import type { InstalledCandidate } from './installed-admission.ts';
import { reserveInstalledAllocation } from './installed-allocations.ts';
import { installedWorkCredential } from './installed-work-credential.ts';
import type { InstalledSigning } from './installed-work-credential.ts';

type Observation = InstalledCandidate & { readonly demand: 'idle' | 'waiting' | 'unknown' };
type InstalledClaim = InstalledSigning & {
  readonly maximumMachines: number;
  readonly startupWindowMs: number;
  readonly provider: PluggableSandboxProvider;
  readonly observations: ReadonlyArray<Observation>;
};

const STARTUP_TTL_SECONDS = 300;

async function recordObservations(context: StoreContext, observations: ReadonlyArray<Observation>) {
  const result = await context.client.query<{ readonly id: string }>(
    `WITH probes AS MATERIALIZED (
       SELECT item.* FROM jsonb_to_recordset($1::jsonb) AS item(
         "workId" text,revision text,demand text,"workspaceId" uuid,"sessionId" text)
       JOIN mechane.workspaces space ON space.id=item."workspaceId"
       JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(space.id,item."sessionId")
       FOR SHARE OF space,s
     )
     UPDATE mechane.managed_work w SET installed_observation=probe.demand,installed_observed_at=clock_timestamp()
       FROM probes probe
      WHERE w.id=probe."workId" AND w.xmin::text=probe.revision
        AND (w.workspace_id,w.session_id)=(probe."workspaceId",probe."sessionId")
      RETURNING w.id`,
    [JSON.stringify(observations)],
  );

  const updated = new Set(result.rows.map((row) => row.id));

  return new Set(
    observations
      .filter((probe) => probe.canStart && probe.demand === 'waiting' && updated.has(probe.workId))
      .map((probe) => probe.workId),
  );
}

async function startLease(context: StoreContext, input: InstalledClaim, candidate: InstalledCandidate) {
  const { workId, workspaceId, environmentId, sessionId, agentId } = candidate;
  const leaseId = managedId('lease');
  const session = { workspaceId, environmentId, sessionId };
  const secret = installedWorkCredential({ ...input, ...session, leaseId });

  const result = await context.client.query(
    `UPDATE mechane.managed_work w SET state='starting',installation_owned=true,token_hash=$2,lease_id=$3,
            polled_at=now(),acknowledged_at=now(),started_at=NULL,latest_heartbeat_at=NULL,
            installed_start_attempts=CASE WHEN w.state='starting' AND w.latest_heartbeat_at IS NULL
              THEN greatest(1,w.installed_start_attempts)+1 ELSE 1 END,
            lease_until=clock_timestamp()+$4*interval '1 second'
      WHERE w.id=$1 AND mechane.workspace_allows_session_effect(w.workspace_id,true,w.session_id)`,
    [workId, secret.digest, leaseId, STARTUP_TTL_SECONDS],
  );

  if (result.rowCount !== 1) {
    return null;
  }

  const generation = await reserveInstalledAllocation(context, {
    ...session,
    workId,
    leaseId,
    provider: input.provider,
    startupWindowMs: input.startupWindowMs,
  });

  return { ...session, generation, agentId };
}

export async function claimInstalledWork(context: StoreContext, input: InstalledClaim) {
  return await context.atomic(async (transaction) => {
    await transaction.client.query("SELECT pg_advisory_xact_lock(hashtext('mechane-machine-capacity'))");

    const ready = await recordObservations(transaction, input.observations);
    const starts = [];

    // A lost race or a policy change can put an unprobed session first. Never skip over it.
    while (ready.size > 0) {
      const [next] = await installedCandidates(transaction, { ...input, maxRows: 1 });

      if (next?.canStart !== true || !ready.delete(next.workId)) {
        break;
      }

      const start = await startLease(transaction, input, next);

      if (start === null) {
        break;
      }

      starts.push(start);
    }

    return starts;
  });
}
