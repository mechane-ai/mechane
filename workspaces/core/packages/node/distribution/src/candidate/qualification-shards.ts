import { QUALIFICATION_SHARDS } from '../constants.ts';
import type { QualificationCoverage, QualificationShard } from '../constants.ts';

const BROWSER_QUALIFICATION_SHARDS: ReadonlySet<QualificationShard> = new Set(['console', 'compute-browser']);

const EXTENDED_COMPUTE_SHARDS: ReadonlySet<QualificationShard> = new Set([
  'compute-capacity',
  'compute-recovery',
  'compute-restore',
]);

/** Selects the catalog coverage required by the release change. */
export function qualificationShards(coverage: QualificationCoverage): ReadonlyArray<QualificationShard> {
  if (coverage === 'full') {
    return QUALIFICATION_SHARDS;
  }

  return QUALIFICATION_SHARDS.filter((shard) => {
    const needsExtendedCompute = coverage === 'release' && EXTENDED_COMPUTE_SHARDS.has(shard);

    return !BROWSER_QUALIFICATION_SHARDS.has(shard) && !needsExtendedCompute;
  });
}
