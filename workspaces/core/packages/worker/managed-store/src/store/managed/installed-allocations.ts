import type { StoreContext } from '@mechane/authority-store';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import type { ManagedReleaseOutcome, ManagedRuntimeSpec } from '@mechane/sandbox-wire';
import { decodeManagedRuntimeSpec } from './environment-runtime.ts';
import { installedReleaseStore } from './installed-release.ts';
import type { InstalledAllocation, InstalledSession } from './installed-session.ts';
import { installedWorkCredential } from './installed-work-credential.ts';
import type { InstalledSigning } from './installed-work-credential.ts';
import { authorizeInstalledWork } from './installed-work-grant.ts';

type Reservation = InstalledSession & {
  readonly provider: PluggableSandboxProvider;
  readonly workId: string;
  readonly leaseId: string;
  readonly startupWindowMs: number;
};

type ProviderState = {
  readonly provider: PluggableSandboxProvider;
  readonly providerScope: string | null;
  readonly launchRequested: boolean | null;
  readonly releaseAttempts: number;
  readonly releaseOutcome: ManagedReleaseOutcome | null;
  readonly releaseBlockedAt: Date | null;
  readonly providerSandboxId: string | null;
  readonly snapshotId: string | null;
};

type AllocationState = ProviderState & {
  readonly generation: number;
  readonly state: 'active' | 'releasing' | 'released';
};

type Generation = { readonly generation: number };
type AllocationCheck = InstalledAllocation &
  ProviderState & {
    readonly releaseRetries: number;
    readonly agentId: string | null;
    readonly action: 'start' | 'touch' | 'release';
  };
type StartingWork = {
  readonly snapshotId: string | null;
  readonly workId: string;
  readonly leaseId: string;
  readonly tokenHash: string;
  readonly runtimeSpec: unknown;
  readonly runtimeDigest: string | null;
};
type CheckBatch = { readonly maxRows: number } & (
  | { readonly release: InstalledAllocation; readonly wake?: never; readonly startupWindowMs?: never }
  | { readonly wake?: InstalledAllocation; readonly release?: never; readonly startupWindowMs: number }
);

type ProviderHandleInput = InstalledAllocation & {
  readonly provider: PluggableSandboxProvider;
  readonly sandboxId: string;
};

type SnapshotInput = InstalledAllocation & { readonly snapshotId: string; readonly releaseAttempts: number };

const CHECK_INTERVAL_SECONDS = 60;

export async function reserveInstalledAllocation(context: StoreContext, input: Reservation): Promise<number> {
  // The dispatcher owns the first startup window before a session wake or sweep can claim another.
  const result = await context.client.query<Generation>(
    `INSERT INTO mechane.managed_installed_allocations AS a
       (workspace_id,environment_id,session_id,work_id,lease_id,generation,provider,allocated_at,launch_generation,launch_requested,next_check_at)
     VALUES ($1,$2,$3,$4,$5,1,$6,now(),1,false,
             CASE WHEN $6='cloudflare' THEN clock_timestamp()+$7*interval '1 millisecond' ELSE now() END)
     ON CONFLICT (workspace_id,session_id) DO UPDATE
       SET generation=a.generation+1,work_id=excluded.work_id,lease_id=excluded.lease_id,
           next_check_at=CASE WHEN a.provider='cloudflare' THEN clock_timestamp()+$7*interval '1 millisecond' ELSE now() END,
           release_started_at=NULL,released_at=NULL,allocated_at=now(),
           launch_generation=a.generation+1,launch_requested=false,provider_sandbox_id=NULL,
           release_attempts=0,release_retries=0,release_outcome=NULL,release_blocked_at=NULL
       WHERE a.released_at IS NOT NULL AND a.environment_id=excluded.environment_id
         AND a.release_outcome IS DISTINCT FROM 'recovery_required' AND a.provider=excluded.provider
     RETURNING generation::float8 AS generation`,
    [
      input.workspaceId,
      input.environmentId,
      input.sessionId,
      input.workId,
      input.leaseId,
      input.provider,
      input.startupWindowMs,
    ],
  );

  const row = result.rows[0];

  if (row === undefined) {
    throw new Error('The prior sandbox allocation is still held.');
  }

  return row.generation;
}

function startupGrant(input: InstalledAllocation & InstalledSigning, row: StartingWork) {
  const credential = installedWorkCredential({ ...input, leaseId: row.leaseId });

  if (credential.digest !== row.tokenHash) {
    return null;
  }

  let runtimeSpec: ManagedRuntimeSpec | null = null;

  if (row.runtimeSpec !== null && row.runtimeDigest !== null) {
    runtimeSpec = decodeManagedRuntimeSpec({ spec: row.runtimeSpec, digest: row.runtimeDigest });
  }

  const { workId, snapshotId } = row;

  return { workId, workSecret: credential.secret, runtimeSpec, snapshotId };
}

export function createInstalledAllocationStore(context: StoreContext) {
  return {
    ...installedReleaseStore(context),
    authorizeComputer: (input: Parameters<typeof authorizeInstalledWork>[1]) => authorizeInstalledWork(context, input),
    async status(input: InstalledSession): Promise<AllocationState | null> {
      const result = await context.client.query<AllocationState>(
        `SELECT generation::float8 AS generation,
                provider,provider_sandbox_id AS "providerSandboxId",snapshot_id AS "snapshotId",
                provider_scope AS "providerScope",CASE WHEN launch_generation=generation THEN launch_requested END AS "launchRequested",
                release_attempts AS "releaseAttempts",release_outcome AS "releaseOutcome",release_blocked_at AS "releaseBlockedAt",
                CASE WHEN released_at IS NOT NULL THEN 'released'
                     WHEN release_started_at IS NOT NULL THEN 'releasing' ELSE 'active' END AS state
           FROM mechane.managed_installed_allocations
          WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3`,
        [input.workspaceId, input.environmentId, input.sessionId],
      );

      return result.rows[0] ?? null;
    },
    async due({ maxRows, release, wake, startupWindowMs }: CheckBatch): Promise<ReadonlyArray<AllocationCheck>> {
      const { workspaceId, environmentId, sessionId, generation } = wake ?? release ?? {};
      const result = await context.client.query<AllocationCheck>(
        `WITH due AS MATERIALIZED (
           SELECT a.workspace_id,a.session_id,a.lease_id,a.work_id,a.release_started_at,a.provider,a.next_check_at
           FROM mechane.managed_installed_allocations a
           WHERE a.released_at IS NULL AND (
             ($3::uuid IS NULL AND a.next_check_at<=now())
             OR (a.workspace_id=$3 AND a.environment_id=$4 AND a.session_id=$5 AND a.generation=$6
                 AND (a.release_started_at IS NULL OR a.next_check_at<=now())))
           ORDER BY a.next_check_at,a.workspace_id,a.session_id LIMIT $1 FOR UPDATE SKIP LOCKED),
         leases AS MATERIALIZED (
           SELECT w.id,w.lease_id,w.state,w.lease_until FROM mechane.managed_work w JOIN due ON w.id=due.work_id
           FOR UPDATE OF w),
         checks AS (
           SELECT due.workspace_id,due.session_id,w.state,
             ($7::int IS NOT NULL AND due.provider='cloudflare' AND w.state='starting' AND due.next_check_at<=now())
               AS can_resume,
             (due.release_started_at IS NOT NULL OR w.id IS NULL OR w.lease_id IS DISTINCT FROM due.lease_id
              OR w.state IN ('queued','stopped') OR w.lease_until IS NULL OR w.lease_until<=clock_timestamp())
               AS should_release FROM due LEFT JOIN leases w ON w.id=due.work_id)
         UPDATE mechane.managed_installed_allocations a
           SET next_check_at=CASE WHEN checks.can_resume AND NOT checks.should_release
               THEN clock_timestamp()+$7*interval '1 millisecond' ELSE now()+$2*interval '1 second' END,
               release_attempts=a.release_attempts+checks.should_release::int,
               release_started_at=CASE WHEN checks.should_release THEN coalesce(a.release_started_at,now()) END
           FROM checks WHERE (a.workspace_id,a.session_id)=(checks.workspace_id,checks.session_id)
             AND ($3::uuid IS NULL OR checks.should_release OR checks.can_resume)
         RETURNING a.workspace_id AS "workspaceId",a.environment_id AS "environmentId",a.session_id AS "sessionId",
           a.generation::float8 AS generation,a.provider,a.provider_sandbox_id AS "providerSandboxId",
           a.snapshot_id AS "snapshotId",
           a.provider_scope AS "providerScope",CASE WHEN a.launch_generation=a.generation THEN a.launch_requested END AS "launchRequested",
           a.release_retries AS "releaseRetries",a.release_attempts AS "releaseAttempts",a.release_outcome AS "releaseOutcome",a.release_blocked_at AS "releaseBlockedAt",
           (SELECT s.agent_id FROM mechane.managed_sessions s WHERE s.workspace_id=a.workspace_id AND s.id=a.session_id) AS "agentId",
           CASE WHEN checks.should_release THEN 'release'
             WHEN checks.state='starting' THEN 'start' ELSE 'touch' END AS action`,
        [maxRows, CHECK_INTERVAL_SECONDS, workspaceId, environmentId, sessionId, generation, startupWindowMs],
      );

      return result.rows;
    },
    async recordProviderHandle({
      workspaceId,
      environmentId,
      sessionId,
      generation,
      provider,
      sandboxId,
    }: ProviderHandleInput): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_installed_allocations
            SET provider_sandbox_id=$6
          WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3 AND generation=$4
            AND provider=$5 AND launch_generation=generation AND launch_requested AND released_at IS NULL AND provider_sandbox_id IS NULL`,
        [workspaceId, environmentId, sessionId, generation, provider, sandboxId],
      );
    },
    async recordSnapshot({
      workspaceId,
      environmentId,
      sessionId,
      generation,
      snapshotId,
      releaseAttempts,
    }: SnapshotInput): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_installed_allocations
            SET snapshot_id=$5
          WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3 AND generation=$4
            AND release_attempts=$6 AND release_started_at IS NOT NULL AND released_at IS NULL`,
        [workspaceId, environmentId, sessionId, generation, snapshotId, releaseAttempts],
      );
    },
    async resumeStartup(input: InstalledAllocation & InstalledSigning) {
      const result = await context.client.query<StartingWork>(
        `SELECT w.id AS "workId",w.lease_id AS "leaseId",w.token_hash AS "tokenHash",
                a.snapshot_id AS "snapshotId",
                e.runtime_spec AS "runtimeSpec",e.runtime_digest AS "runtimeDigest"
         FROM mechane.managed_installed_allocations a JOIN mechane.managed_work w
           ON a.work_id=w.id AND a.lease_id=w.lease_id
         JOIN mechane.managed_environments e ON e.workspace_id=a.workspace_id AND e.id=a.environment_id
         JOIN mechane.managed_sessions s ON s.workspace_id=a.workspace_id AND s.id=a.session_id
           AND s.environment_id=a.environment_id AND s.status<>'terminated' AND s.archived_at IS NULL
         WHERE a.workspace_id=$1 AND a.environment_id=$2 AND a.session_id=$3 AND a.generation=$4
           AND mechane.workspace_allows_session_effect(a.workspace_id,true,a.session_id)
           AND a.release_started_at IS NULL AND a.released_at IS NULL
           AND w.state='starting' AND w.lease_until>clock_timestamp() AND NOT w.effects_exposed`,
        [input.workspaceId, input.environmentId, input.sessionId, input.generation],
      );

      const row = result.rows[0];

      if (row === undefined) {
        return null;
      }

      return startupGrant(input, row);
    },
    async expireLost(input: InstalledAllocation): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_work w
            SET lease_until=LEAST(w.lease_until,clock_timestamp()),
                state=CASE WHEN w.state='active' AND NOT w.effects_exposed THEN 'starting' ELSE w.state END
           FROM mechane.managed_installed_allocations a
          WHERE a.workspace_id=$1 AND a.environment_id=$2 AND a.session_id=$3 AND a.generation=$4
            AND a.release_started_at IS NULL AND a.released_at IS NULL
            AND (w.id,w.lease_id)=(a.work_id,a.lease_id)`,
        [input.workspaceId, input.environmentId, input.sessionId, input.generation],
      );
    },
  };
}
