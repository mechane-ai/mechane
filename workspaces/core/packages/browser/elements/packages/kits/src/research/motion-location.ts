import type { MotionClip, MotionView } from './motion-types.ts';
import { motionZoomLevels } from './motion-types.ts';
import { normalizeMotionView } from './motion-view.ts';

function integer(params: URLSearchParams, name: string): number | undefined {
  const text = params.get(name);

  if (text === null || !/^-?\d+$/.test(text)) {
    return undefined;
  }

  const value = Number(text);

  return Number.isSafeInteger(value) ? value : undefined;
}

/** Restore the tick and supported inspection choices from a shared link. */
export function readMotionLocation(clip: MotionClip, params: URLSearchParams) {
  const arm = integer(params, 'arm');
  const actor = params.get('actor')?.replace(/^~/u, '') ?? null;
  const metric = params.get('metric')?.replace(/^~/u, '') ?? null;
  const zoom = motionZoomLevels.find((level) => level === integer(params, 'zoom')) ?? 1;

  return {
    tick: Math.max(clip.first, Math.min(clip.last, integer(params, 'tick') ?? clip.first)),
    isNative: params.get('footage') === '1',
    view: normalizeMotionView(clip, {
      selected: arm !== undefined && actor !== null ? { arm, id: actor } : null,
      zoom,
      isFollowing: params.get('follow') === '1',
      showTrails: params.get('trails') !== '0',
      showRegions: params.get('regions') !== '0',
      ...(metric === null ? {} : { metric }),
    }),
  };
}

/** Keep shared links short by omitting the default camera and overlays. */
export function writeMotionLocation(tick: number, view: MotionView, isNative = false): URLSearchParams {
  const params = new URLSearchParams({ tick: String(tick) });

  if (view.selected !== null) {
    params.set('arm', String(view.selected.arm));
    // A prefix preserves numeric-looking identifiers in routers that decode JSON query values.
    params.set('actor', `~${view.selected.id}`);
  }

  if (view.zoom !== 1) {
    params.set('zoom', String(view.zoom));
  }

  if (view.isFollowing) {
    params.set('follow', '1');
  }

  if (!view.showTrails) {
    params.set('trails', '0');
  }

  if (!view.showRegions) {
    params.set('regions', '0');
  }

  if (view.metric !== undefined) {
    params.set('metric', `~${view.metric}`);
  }

  if (isNative) {
    params.set('footage', '1');
  }

  return params;
}
