import type { ControlStore } from '@mechane/control-store';
import { reportRecoveryFailure } from '../http/failure.ts';

type Observation = NonNullable<Awaited<ReturnType<ControlStore['managed']['installed']['observeProgress']>>>;
type SweepInput = { readonly store: ControlStore; readonly limitCount: number; readonly sweepAtMs: number };
type Transition = {
  readonly kind: 'repair_required' | 'stalled_at_capacity';
  readonly previous: number;
  readonly current: number;
};

function reportTransition(observation: Observation, { kind, previous, current }: Transition): void {
  if (previous === current) {
    return;
  }

  if (current === 0) {
    console.log({ event: 'managed.installed.resolved', kind, sinceMs: previous, ...observation });

    return;
  }

  console.error({ event: 'managed.installed.incident', kind, sinceMs: current, ...observation });
}

export async function reportInstalledProgress({ store, ...sweep }: SweepInput): Promise<void> {
  try {
    const observation = await store.managed.installed.observeProgress(sweep);

    if (observation === null) {
      return;
    }

    console.log({ event: 'managed.installed.progress', ...observation });
    reportTransition(observation, {
      kind: 'repair_required',
      previous: observation.previousRepairSinceMs,
      current: observation.repairSinceMs,
    });
    reportTransition(observation, {
      kind: 'stalled_at_capacity',
      previous: observation.previousStalledSinceMs,
      current: observation.stalledSinceMs,
    });
  } catch (failure) {
    reportRecoveryFailure('installed-progress', failure);
  }
}
