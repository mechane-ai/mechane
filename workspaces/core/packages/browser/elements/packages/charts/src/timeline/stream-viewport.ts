import type { NumericDomain } from '../plot/scale.ts';

export const streamTimeUnit = { minute: 60_000, hour: 3_600_000, day: 86_400_000 } as const;
const spanLimit = { minimumMinutes: 5, maximumDays: 36_600 } as const;
const MINIMUM_SPAN = spanLimit.minimumMinutes * streamTimeUnit.minute;
const MAXIMUM_SPAN = spanLimit.maximumDays * streamTimeUnit.day;
const FIT_MARGIN = 0.08;
const LATEST_MARGIN = 0.14;
const HALF = 0.5;
const MAXIMUM_SCROLL_WIDTH = 4_000_000;

const presetLength = { hours: 4, days: 3, weekViewDays: 28 } as const;

const windows = {
  hours: presetLength.hours * streamTimeUnit.hour,
  days: presetLength.days * streamTimeUnit.day,
  weeks: presetLength.weekViewDays * streamTimeUnit.day,
} as const;

export type StreamWindowPreset = keyof typeof windows;

export function streamWindowSpan(preset: StreamWindowPreset): number {
  return windows[preset];
}

export function fitStreamWindow([start, end]: NumericDomain): NumericDomain {
  const span = Math.max(MINIMUM_SPAN, (end - start) / (1 - FIT_MARGIN - FIT_MARGIN));
  const margin = (span - (end - start)) * HALF;

  return [start - margin, end + margin];
}

export function latestStreamWindow(data: NumericDomain, span?: number): NumericDomain {
  if (span === undefined) {
    const fit = fitStreamWindow(data);

    if (fit[1] - fit[0] <= windows.hours) {
      return fit;
    }
  }

  const duration = span ?? windows.hours;
  const stop = data[1] + LATEST_MARGIN * duration;

  return [stop - duration, stop];
}

export function zoomStreamWindow(view: NumericDomain, span: number, anchorFraction: number): NumericDomain {
  const duration = Math.min(MAXIMUM_SPAN, Math.max(MINIMUM_SPAN, span));
  const anchor = Math.min(1, Math.max(0, anchorFraction));
  const start = view[0] + anchor * (view[1] - view[0] - duration);

  return [start, start + duration];
}

type StreamScrollGeometry = {
  readonly width: number;
  readonly scrollLeft: number;
  readonly domain: NumericDomain;
  readonly span: number;
};

export function streamScrollGeometry(
  data: NumericDomain,
  view: NumericDomain,
  visibleWidth: number,
): StreamScrollGeometry {
  const span = view[1] - view[0];
  const start = Math.min(data[0] - span, view[0]);
  const end = Math.max(data[1] + span, view[1]);
  const travel = end - start - span;
  // Browsers cap element width. A compressed scrollbar can still address the full history at minute-scale zoom.
  const width = Math.max(visibleWidth, Math.min(MAXIMUM_SCROLL_WIDTH, ((end - start) / span) * visibleWidth));
  const scrollLeft = travel > 0 ? ((view[0] - start) / travel) * (width - visibleWidth) : 0;

  return { width, scrollLeft, domain: [start, end], span };
}

export function streamWindowAtScroll(
  geometry: StreamScrollGeometry,
  visibleWidth: number,
  scrollLeft: number,
): NumericDomain {
  const scrollable = geometry.width - visibleWidth;
  const progress = scrollable > 0 ? Math.max(0, Math.min(1, scrollLeft / scrollable)) : 0;
  const [first, last] = geometry.domain;
  const start = first + progress * (last - first - geometry.span);

  return [start, start + geometry.span];
}
