import { motionZoomLevels } from './motion-types.ts';
import type { MotionBounds, MotionClip, MotionView, MotionZoom } from './motion-types.ts';

export const defaultMotionView: Readonly<MotionView> = {
  selected: null,
  zoom: 1,
  isFollowing: false,
  showTrails: true,
  showRegions: true,
};

export function normalizeMotionView(clip: Pick<MotionClip, 'arms'>, input: Partial<MotionView>): MotionView {
  const requested = input.selected;
  const arm = requested === null || requested === undefined ? undefined : clip.arms[requested.arm];
  const selected = arm?.tracks.some((track) => track.id === requested?.id) === true ? (requested ?? null) : null;
  const zoom = motionZoomLevels.find((level) => level === input.zoom) ?? 1;

  const hasMetric = clip.arms.some(
    (candidate) => candidate.metrics?.some((metric) => metric.label === input.metric) === true,
  );

  return {
    selected,
    zoom,
    isFollowing: zoom > 1 && selected !== null && input.isFollowing === true,
    showTrails: input.showTrails !== false,
    showRegions: input.showRegions !== false,
    ...(hasMetric && input.metric !== undefined ? { metric: input.metric } : {}),
  };
}

export function inspectedMetric(clip: MotionClip, view: MotionView): string | undefined {
  return view.metric ?? clip.arms.find((arm) => (arm.metrics?.length ?? 0) > 0)?.metrics?.[0]?.label;
}

const halves = 2;

function windowAt([min, max]: readonly [number, number], center: number, zoom: MotionZoom): readonly [number, number] {
  const span = (max - min) / zoom;
  const start = Math.max(min, Math.min(max - span, center - span / halves));

  return [start, start + span];
}

/** Every comparison arm uses the same camera, including when following an actor in one arm. */
export function motionCamera(
  bounds: MotionBounds,
  view: MotionView,
  actor: { readonly x: number; readonly y: number } | undefined,
): MotionBounds {
  if (view.zoom === 1) {
    return bounds;
  }

  const [left, top, right, bottom] = bounds;
  const focus = view.isFollowing ? actor : undefined;
  const [xmin, xmax] = windowAt([left, right], focus?.x ?? (left + right) / halves, view.zoom);
  const [ymin, ymax] = windowAt([top, bottom], focus?.y ?? (top + bottom) / halves, view.zoom);

  return [xmin, ymin, xmax, ymax];
}
