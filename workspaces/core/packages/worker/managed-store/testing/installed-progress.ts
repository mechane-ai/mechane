import { openPool } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { observeInstalledProgress } from '../src/store/managed/installed-progress.ts';

const TEST_TIMEOUT_MS = 5000;
const SWEEP_AT_MS = 120_000;
const REPAIR_SINCE_MS = 60_000;

const quiet = {
  repairRequiredCount: 0,
  repairScanComplete: true,
  runnableCount: 0,
  runnableScanComplete: true,
  blockedDemandCount: 0,
  unverifiedDemandCount: 0,
  lastAllocatedAtMs: 0,
  lastReleasedAtMs: 0,
  lastTransitionAtMs: 0,
  oldestDemandAtMs: 0,
  oldestRunnableAtMs: 0,
  oldestBlockedAtMs: 0,
  oldestUnverifiedAtMs: 0,
  oldestRunnableObservationAtMs: 0,
  oldestBlockedObservationAtMs: 0,
  oldestUnverifiedObservationAtMs: 0,
  previousStalledSinceMs: 0,
  previousSweepAtMs: REPAIR_SINCE_MS,
  previousWorkId: null,
  firstWorkId: null,
} as const;

type Progress = NonNullable<Awaited<ReturnType<typeof observeInstalledProgress>>>;
type ReleaseSample = Pick<Progress, 'heldCount' | 'previousRepairSinceMs'> & {
  readonly hasPendingBlockedRelease: boolean;
};

void test(
  'a pending release after a block preserves an existing repair until release is confirmed',
  { timeout: TEST_TIMEOUT_MS },
  async (context) => {
    const client = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
    const store: StoreContext = { client, atomic: async (operation) => await operation(store) };

    context.after(async () => await client.end());

    async function observe(release: ReleaseSample): ReturnType<typeof observeInstalledProgress> {
      const query = context.mock.method(client, 'query', async () => ({ rows: [{ ...quiet, ...release }] }));

      try {
        return await observeInstalledProgress(store, { sweepAtMs: SWEEP_AT_MS, limitCount: 1 });
      } finally {
        query.mock.restore();
      }
    }

    const blocked = { heldCount: 1, hasPendingBlockedRelease: true, previousRepairSinceMs: REPAIR_SINCE_MS };
    const pending = await observe(blocked);
    const confirmed = await observe({ ...blocked, hasPendingBlockedRelease: false, heldCount: 0 });
    const conflict = await observe({ ...blocked, previousRepairSinceMs: 0 });
    const unrelated = await observe({ ...blocked, hasPendingBlockedRelease: false });

    assert.equal(pending?.repairSinceMs, REPAIR_SINCE_MS);
    assert.equal(pending.repairScanComplete, false);
    assert.equal(confirmed?.repairSinceMs, 0);
    assert.equal(conflict?.repairSinceMs, 0);
    assert.equal(conflict.repairScanComplete, true);
    assert.equal(unrelated?.repairSinceMs, 0);
  },
);
