import { QUALIFICATION_SHARDS } from '../constants.ts';
import type { QualificationCoverage, QualificationShard } from '../constants.ts';

/** The installed CLI, Worker and guest must work together before promotion. */
export function qualificationShards(coverage: QualificationCoverage): ReadonlyArray<QualificationShard> {
  return coverage === 'full' ? QUALIFICATION_SHARDS : ['compute-installed'];
}
