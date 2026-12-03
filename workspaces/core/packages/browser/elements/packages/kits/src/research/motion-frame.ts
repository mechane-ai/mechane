import { invalidMotion } from './motion-error.tsx';
import type { MotionClip, MotionPoint, MotionTrack } from './motion-types.ts';

const halves = 2;
const steps = 12;

function previousIndex(samples: ReadonlyArray<readonly [number, ...ReadonlyArray<unknown>]>, tick: number): number {
  let lower = 0;
  let upper = samples.length;

  while (lower < upper) {
    const middle = Math.floor((lower + upper) / halves);

    if ((samples[middle]?.[0] ?? Number.POSITIVE_INFINITY) <= tick) {
      lower = middle + 1;
    } else {
      upper = middle;
    }
  }

  return lower - 1;
}

function position(points: ReadonlyArray<MotionPoint>, tick: number) {
  const index = previousIndex(points, tick);
  const left = points[index];

  if (left === undefined) {
    return null;
  }

  const right = points[index + 1] ?? left;
  const fraction = right === left ? 0 : (tick - left[0]) / (right[0] - left[0]);

  return {
    x: left[1] + fraction * (right[1] - left[1]),
    y: left[2] + fraction * (right[2] - left[2]),
    sampled: left[0] === tick,
  };
}

function actorsAt(tracks: ReadonlyArray<MotionTrack>, tick: number, hz: number) {
  return tracks.flatMap(({ id, label, points, end, notes = [] }) => {
    if (tick > end) {
      return [];
    }

    const current = position(points, tick);

    if (current === null) {
      return [];
    }

    const start = Math.max(points[0]?.[0] ?? tick, tick - hz);

    const samples = Array.from({ length: steps + 1 }, (_, index) =>
      position(points, start + ((tick - start) * index) / steps),
    );

    const trail = samples.flatMap((point, index) => {
      const previous = samples[index - 1];

      return point === null || (previous?.x === point.x && previous.y === point.y) ? [] : [[point.x, point.y] as const];
    });

    return [{ id, label, ...current, trail, note: notes[previousIndex(notes, tick)] }];
  });
}

/** A seek in either direction has the same result. Only positions interpolate, within a single observed segment. */
export function motionSceneAt(clip: MotionClip, tick: number) {
  if (!Number.isSafeInteger(tick) || tick < clip.first || tick > clip.last) {
    return invalidMotion('Choose an integer tick inside the motion window.');
  }

  return clip.arms.map((arm) => ({
    label: arm.label,
    regions: arm.regions ?? [],
    actors: actorsAt(arm.tracks, tick, clip.hz),
    metrics: (arm.metrics ?? []).map(({ label, values }) => ({
      label,
      value: values[previousIndex(values, tick)]?.[1] ?? null,
    })),
  }));
}
