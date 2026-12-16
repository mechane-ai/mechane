import type { StoreContext } from '@mechane/authority-store';
import { Schema } from 'effect';

type Sweep = { readonly sweepAtMs: number; readonly limitCount: number };

const Progress = Schema.Struct({
  heldCount: Schema.Number,
  repairRequiredCount: Schema.Number,
  repairScanComplete: Schema.Boolean,
  runnableCount: Schema.Number,
  runnableScanComplete: Schema.Boolean,
  blockedDemandCount: Schema.Number,
  unverifiedDemandCount: Schema.Number,
  lastAllocatedAtMs: Schema.Number,
  lastTransitionAtMs: Schema.Number,
  oldestDemandAtMs: Schema.Number,
  repairSinceMs: Schema.Number,
  stalledSinceMs: Schema.Number,
  previousRepairSinceMs: Schema.Number,
  previousStalledSinceMs: Schema.Number,
});

// Duplicate cron deliveries must not advance the stall counter. Incomplete observations
// cannot close an open incident.
export async function observeInstalledProgress(context: StoreContext, input: Sweep) {
  const result = await context.client.query(
    `WITH previous AS MATERIALIZED (
       SELECT * FROM mechane.installed_progress WHERE sweep_at_ms < $1 FOR UPDATE
     ), inventory AS (
       SELECT count(*) FILTER (WHERE released_at IS NULL) AS held,
              count(*) FILTER (WHERE released_at IS NULL AND release_outcome='repair_required') AS repairs,
              count(*) FILTER (WHERE released_at IS NULL AND release_started_at IS NOT NULL AND
                (release_outcome IS NULL OR release_outcome IN ('retryable','conflict')))=0 AS repair_complete,
              coalesce(floor(extract(epoch FROM max(allocated_at))*1000),0)::float8 AS allocated,
              coalesce(floor(extract(epoch FROM max(greatest(allocated_at,release_started_at,
                release_blocked_at,released_at)))*1000),0)::float8 AS transitioned
       FROM mechane.managed_installed_allocations
     ), demand AS (
       SELECT count(*) FILTER (WHERE is_allowed AND installed_observation='waiting') AS runnable,
              count(*) FILTER (WHERE NOT is_allowed AND installed_observation='waiting') AS blocked,
              count(*) FILTER (WHERE coalesce(installed_observation,'unknown')='unknown') AS unverified,
              count(*) FILTER (WHERE is_allowed AND coalesce(installed_observation,'unknown')='unknown')=0 AS demand_complete,
              coalesce(floor(extract(epoch FROM min(demanded_at)
                FILTER (WHERE installed_observation='waiting'))*1000),0)::float8 AS oldest
       FROM mechane.installed_admission WHERE eligible_at<=now()
     ), sample AS (
       SELECT *, ($2::int>0 AND held >= $2 AND runnable>0) AS waiting,
              allocated>last_allocated_at_ms AS advanced
       FROM previous CROSS JOIN inventory CROSS JOIN demand
     )
     UPDATE mechane.installed_progress p SET
       sweep_at_ms=$1, last_allocated_at_ms=s.allocated,
       was_waiting=s.waiting,
       repair_since_ms=CASE WHEN s.repairs>0 THEN coalesce(s.repair_since_ms,$1)
                            WHEN NOT s.repair_complete THEN s.repair_since_ms END,
       stalled_since_ms=CASE
         WHEN s.advanced OR s.held<$2 OR $2=0 OR (s.demand_complete AND s.runnable=0) THEN NULL
         WHEN s.stalled_since_ms IS NOT NULL THEN s.stalled_since_ms
         WHEN s.waiting AND s.was_waiting AND $1-s.sweep_at_ms=60000 THEN s.sweep_at_ms END
     FROM sample s WHERE p.singleton
     RETURNING s.held::float8 AS "heldCount", s.repairs::float8 AS "repairRequiredCount",
       s.repair_complete AS "repairScanComplete", s.runnable::float8 AS "runnableCount",
       s.blocked::float8 AS "blockedDemandCount", s.unverified::float8 AS "unverifiedDemandCount",
       s.demand_complete AS "runnableScanComplete", s.allocated AS "lastAllocatedAtMs",
       s.transitioned AS "lastTransitionAtMs", s.oldest AS "oldestDemandAtMs",
       coalesce(p.repair_since_ms,0)::float8 AS "repairSinceMs",
       coalesce(p.stalled_since_ms,0)::float8 AS "stalledSinceMs",
       coalesce(s.repair_since_ms,0)::float8 AS "previousRepairSinceMs",
       coalesce(s.stalled_since_ms,0)::float8 AS "previousStalledSinceMs"`,
    [input.sweepAtMs, input.limitCount],
  );

  return result.rows.length === 0 ? null : { ...input, ...Schema.decodeUnknownSync(Progress)(result.rows[0]) };
}
