import type { StoreContext } from '@mechane/authority-store';
import { InstalledProgressStatus } from '@mechane/protocol';
import { Duration, Schema, Struct } from 'effect';

type Sweep = { readonly sweepAtMs: number; readonly limitCount: number };
const SWEEP_INTERVAL = Duration.minutes(1);
const STALE_SWEEP = Duration.minutes(2);
const STALE_OBSERVATION = Duration.minutes(20);

const Sample = Schema.Struct({
  heldCount: Schema.Number,
  repairRequiredCount: Schema.Number,
  repairScanComplete: Schema.Boolean,
  hasPendingBlockedRelease: Schema.Boolean,
  runnableCount: Schema.Number,
  runnableScanComplete: Schema.Boolean,
  blockedDemandCount: Schema.Number,
  unverifiedDemandCount: Schema.Number,
  lastAllocatedAtMs: Schema.Number,
  lastReleasedAtMs: Schema.Number,
  lastTransitionAtMs: Schema.Number,
  oldestDemandAtMs: Schema.Number,
  oldestRunnableAtMs: Schema.Number,
  oldestBlockedAtMs: Schema.Number,
  oldestUnverifiedAtMs: Schema.Number,
  oldestRunnableObservationAtMs: Schema.Number,
  oldestBlockedObservationAtMs: Schema.Number,
  oldestUnverifiedObservationAtMs: Schema.Number,
  previousRepairSinceMs: Schema.Number,
  previousStalledSinceMs: Schema.Number,
  previousSweepAtMs: Schema.Number,
  previousWorkId: Schema.NullOr(Schema.String),
  firstWorkId: Schema.NullOr(Schema.String),
});
type Sample = Omit<typeof Sample.Type, 'hasPendingBlockedRelease'>;
type IncidentInput = { readonly sweepAtMs: number; readonly sample: Sample };

function decodeSample(row: unknown): Sample {
  const { hasPendingBlockedRelease, ...sample } = Schema.decodeUnknownSync(Sample)(row);

  // A repair receipt wakes release before the final save and stop are confirmed.
  // Conflicts also set the block timestamp, so a pending release alone cannot open an incident.
  if (hasPendingBlockedRelease && sample.previousRepairSinceMs > 0) {
    return { ...sample, repairScanComplete: false };
  }

  return sample;
}

async function sampleQueues(context: StoreContext, input: Sweep): Promise<Sample | null> {
  const result = await context.client.query(
    `WITH previous AS MATERIALIZED (
       SELECT * FROM mechane.installed_progress WHERE sweep_at_ms < $1 FOR UPDATE
     ), inventory AS (
       SELECT count(*) FILTER (WHERE released_at IS NULL) AS "heldCount",
              count(*) FILTER (WHERE released_at IS NULL AND release_outcome='repair_required') AS "repairRequiredCount",
              count(*) FILTER (WHERE released_at IS NULL AND release_started_at IS NOT NULL AND
                (release_outcome IS NULL OR release_outcome IN ('retryable','conflict')))=0 AS "repairScanComplete",
              count(*) FILTER (WHERE released_at IS NULL AND release_outcome='pending'
                AND release_blocked_at IS NOT NULL)>0 AS "hasPendingBlockedRelease",
              coalesce(floor(extract(epoch FROM max(allocated_at))*1000),0)::float8 AS "lastAllocatedAtMs",
              floor(extract(epoch FROM max(released_at) FILTER (WHERE release_outcome='completed'))*1000) AS released,
              coalesce(floor(extract(epoch FROM max(greatest(allocated_at,release_started_at,
                release_blocked_at,released_at)))*1000),0)::float8 AS "lastTransitionAtMs"
       FROM mechane.managed_installed_allocations
     ), due AS (
       SELECT work_id,demanded_at,is_allowed AND $2::int>0 AS allowed,
              installed_observation IS NOT DISTINCT FROM 'waiting' AS waiting,
              floor(extract(epoch FROM demanded_at)*1000)::float8 AS demand_ms,
              coalesce(floor(extract(epoch FROM installed_observed_at)*1000),0)::float8 AS observed_ms
       FROM mechane.installed_dispatch_admission WHERE eligible_at<=now() AND installed_observation IS DISTINCT FROM 'idle'
     ), demand AS (
       SELECT count(*) FILTER (WHERE allowed AND waiting) AS "runnableCount",
              count(*) FILTER (WHERE NOT allowed AND waiting) AS "blockedDemandCount",
              count(*) FILTER (WHERE NOT waiting) AS "unverifiedDemandCount",
              count(*) FILTER (WHERE allowed AND NOT waiting)=0 AS "runnableScanComplete",
              coalesce(min(demand_ms) FILTER (WHERE waiting),0) AS "oldestDemandAtMs",
              coalesce(min(demand_ms) FILTER (WHERE allowed AND waiting),0) AS "oldestRunnableAtMs",
              coalesce(min(demand_ms) FILTER (WHERE NOT allowed AND waiting),0) AS "oldestBlockedAtMs",
              coalesce(min(demand_ms) FILTER (WHERE NOT waiting),0) AS "oldestUnverifiedAtMs",
              coalesce(min(observed_ms) FILTER (WHERE allowed AND waiting),0) AS "oldestRunnableObservationAtMs",
              coalesce(min(observed_ms) FILTER (WHERE NOT allowed AND waiting),0) AS "oldestBlockedObservationAtMs",
              coalesce(min(observed_ms) FILTER (WHERE NOT waiting),0) AS "oldestUnverifiedObservationAtMs",
              (SELECT work_id FROM due WHERE allowed AND waiting ORDER BY demanded_at,work_id LIMIT 1) AS "firstWorkId"
       FROM due
     )
     SELECT inventory.*,demand.*,sweep_at_ms AS "previousSweepAtMs",oldest_runnable_work_id AS "previousWorkId",
            greatest(last_released_at_ms,released)::float8 AS "lastReleasedAtMs",
            coalesce(repair_since_ms,0) AS "previousRepairSinceMs",coalesce(stalled_since_ms,0) AS "previousStalledSinceMs"
       FROM previous CROSS JOIN inventory CROSS JOIN demand`,
    [input.sweepAtMs, input.limitCount],
  );

  if (result.rows.length === 0) {
    return null;
  }

  return decodeSample(result.rows[0]);
}

// A grant to a different session cannot resolve starvation. Keep the original incident
// through an incomplete scan, even when the oldest waiter cannot be probed.
function stalledQueue({ sweepAtMs, sample }: IncidentInput) {
  const { previousStalledSinceMs, previousSweepAtMs, firstWorkId, previousWorkId } = sample;
  const sameWait =
    firstWorkId !== null && firstWorkId === previousWorkId && sample.oldestRunnableAtMs <= previousSweepAtMs;

  if (previousStalledSinceMs > 0 && !sample.runnableScanComplete) {
    return { workId: previousWorkId, stalledSinceMs: previousStalledSinceMs };
  }

  if (sameWait && previousStalledSinceMs > 0) {
    return { workId: firstWorkId, stalledSinceMs: previousStalledSinceMs };
  }

  if (sameWait && sweepAtMs - previousSweepAtMs === Duration.toMillis(SWEEP_INTERVAL)) {
    return { workId: firstWorkId, stalledSinceMs: previousSweepAtMs };
  }

  return { workId: firstWorkId, stalledSinceMs: 0 };
}

function repairStartedAt({ sweepAtMs, sample }: IncidentInput): number {
  if (sample.repairRequiredCount > 0 && sample.previousRepairSinceMs === 0) {
    return sweepAtMs;
  }

  if (sample.repairRequiredCount === 0 && sample.repairScanComplete) {
    return 0;
  }

  return sample.previousRepairSinceMs;
}

function hasCompleteScan({ sweepAtMs, sample }: IncidentInput): boolean {
  if (!sample.repairScanComplete || sample.unverifiedDemandCount > 0) {
    return false;
  }

  const cutoffMs = sweepAtMs - Duration.toMillis(STALE_OBSERVATION);

  if (sample.runnableCount > 0 && sample.oldestRunnableObservationAtMs <= cutoffMs) {
    return false;
  }

  return sample.blockedDemandCount === 0 || sample.oldestBlockedObservationAtMs > cutoffMs;
}

export async function observeInstalledProgress(context: StoreContext, input: Sweep) {
  return await context.atomic(async (transaction) => {
    const sample = await sampleQueues(transaction, input);

    if (sample === null) {
      return null;
    }

    const incident = { sweepAtMs: input.sweepAtMs, sample };
    const { workId, stalledSinceMs } = stalledQueue(incident);
    const repairSinceMs = repairStartedAt(incident);
    const isComplete = hasCompleteScan(incident);
    const progress = Struct.omit(sample, ['firstWorkId', 'previousWorkId', 'previousSweepAtMs']);

    await transaction.client.query(
      `UPDATE mechane.installed_progress SET sweep_at_ms=$1,last_allocated_at_ms=$2,last_released_at_ms=$3,
         oldest_runnable_work_id=$4,was_waiting=$4::text IS NOT NULL,
         stalled_since_ms=nullif($5::bigint,0),repair_since_ms=nullif($6::bigint,0),
         complete_sweep_at_ms=CASE WHEN $7 THEN $1::bigint END
       WHERE singleton`,
      [
        input.sweepAtMs,
        sample.lastAllocatedAtMs,
        sample.lastReleasedAtMs,
        workId,
        stalledSinceMs,
        repairSinceMs,
        isComplete,
      ],
    );

    return { ...input, ...progress, stalledSinceMs, repairSinceMs };
  });
}

const Health = Schema.Struct({
  sweepAgeMs: Schema.Int,
  hasStalled: Schema.Boolean,
  needsRepair: Schema.Boolean,
  isComplete: Schema.Boolean,
});

export async function installedProgressStatus(context: StoreContext): Promise<InstalledProgressStatus> {
  const result = await context.client.query(
    `SELECT floor(extract(epoch FROM now())*1000)::bigint-sweep_at_ms AS "sweepAgeMs",
            stalled_since_ms IS NOT NULL AS "hasStalled", repair_since_ms IS NOT NULL AS "needsRepair",
            complete_sweep_at_ms IS NOT DISTINCT FROM sweep_at_ms AS "isComplete"
       FROM mechane.installed_progress WHERE singleton`,
  );

  if (result.rows.length === 0) {
    return InstalledProgressStatus.Unknown;
  }

  const health = Schema.decodeUnknownSync(Health)(result.rows[0]);

  if (health.sweepAgeMs < 0) {
    return InstalledProgressStatus.Unknown;
  }

  if (health.sweepAgeMs >= Duration.toMillis(STALE_SWEEP)) {
    return InstalledProgressStatus.SweepMissing;
  }

  if (health.hasStalled) {
    return InstalledProgressStatus.StalledRunnable;
  }

  if (health.needsRepair) {
    return InstalledProgressStatus.RepairRequired;
  }

  if (!health.isComplete) {
    return InstalledProgressStatus.Unknown;
  }

  return InstalledProgressStatus.Ok;
}
