import { stackSpans } from '@ui-sdk/core';
import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { hasUniqueIds } from '../chart-input.ts';
import type { NumericDomain } from '../plot/scale.ts';

/** One horizontal swimlane in a trace timeline, such as a thread, worker, or service. */
export type TraceLane = {
  readonly id: string;
  readonly label: string;
  /** Default hue for spans in this lane when neither the span nor its category sets one. */
  readonly tone?: ChartTone | undefined;
};

/** One named span category used for color-coding and legend filtering. */
export type TraceCategory = { readonly id: string; readonly label: string; readonly tone: ChartTone };

/** One timed execution span drawn as a horizontal bar in a swimlane. */
export type TraceSpan = {
  readonly id: string;
  readonly laneId: string;
  readonly parentId?: string | undefined;
  readonly label: string;
  readonly detail?: string | undefined;
  /** Start offset in the timeline's numeric unit. */
  readonly start: number;
  /** End offset in the timeline's numeric unit; must be >= start. */
  readonly end: number;
  /** Category id matching `categories` for color-coding and filtering. */
  readonly category?: string | undefined;
  /** Direct hue override; takes precedence over category and lane tone. */
  readonly tone?: ChartTone | undefined;
  /** Short badge shown beside the span name in the selection bar, such as an HTTP status or token count. */
  readonly badge?: string | undefined;
  /** Other span ids kept at full emphasis when this span is selected. */
  readonly relatedIds?: ReadonlyArray<string> | undefined;
};

/** An action wired into the contextual selection bar below the timeline. */
export type TraceAction = {
  readonly id: string;
  readonly label: string;
  readonly onSelect?: (() => void) | undefined;
  readonly href?: string | undefined;
  readonly isExternal?: boolean | undefined;
};

/** A directed handoff or causal connector drawn between two spans across lanes. */
export type TraceLink = {
  readonly id: string;
  readonly fromSpanId: string;
  readonly toSpanId: string;
  readonly label?: string | undefined;
  readonly tone?: ChartTone | undefined;
};

/** The most lanes and spans one trace timeline draws before requiring aggregation. */
export const traceTimelineLimits = { lanes: 24, spans: 2000 } as const;

export const TRACE_ROW_HEIGHT = 26;
export const TRACE_LANE_PADDING = 6;
export const TRACE_BAR_HEIGHT = 18;
export const TRACE_BAR_MIN_WIDTH = 4;

const HALF = 0.5;
const MIN_WINDOW_RATIO = 0.005;
const ZOOM_BUTTON_FACTOR = 0.7;
const PAN_RATIO = 0.2;
const FIT_PAD_RATIO = 0.15;
const LINK_FORWARD_MIN_GAP = 10;
const LINK_CORNER_RADIUS = 6;
const LINK_MID_STEP_MAX = 12;
const LINK_ARROW_LENGTH = 5;
const LINK_ARROW_HALF_WIDTH = 3;
const LINK_ANCHOR_INSET = 2;
const LINK_TARGET_OFFSET = 6;
const LINK_SAME_ROW_HOP = 8;
const ALIGN_EPSILON = 0.5;

export function traceProblem({
  lanes,
  spans,
  domain,
}: {
  readonly lanes: ReadonlyArray<TraceLane>;
  readonly spans: ReadonlyArray<TraceSpan>;
  readonly domain: NumericDomain;
}): string | undefined {
  const [start, end] = domain;

  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return 'The trace domain must have finite, ordered endpoints.';
  }

  if (lanes.length === 0) {
    return 'A trace timeline needs at least one lane.';
  }

  if (lanes.length > traceTimelineLimits.lanes) {
    return `This chart draws at most ${traceTimelineLimits.lanes} lanes.`;
  }

  if (spans.length > traceTimelineLimits.spans) {
    return `This chart draws at most ${traceTimelineLimits.spans} spans.`;
  }

  if (!hasUniqueIds(lanes)) {
    return 'Trace lanes must have unique identifiers.';
  }

  if (!hasUniqueIds(spans)) {
    return 'Trace spans must have unique identifiers.';
  }

  const laneIds = new Set(lanes.map((lane) => lane.id));

  for (const span of spans) {
    if (!laneIds.has(span.laneId)) {
      return `Span "${span.id}" references an unknown lane "${span.laneId}".`;
    }

    if (!Number.isFinite(span.start) || !Number.isFinite(span.end) || span.end < span.start) {
      return `Span "${span.id}" must have finite, ordered endpoints.`;
    }
  }

  return undefined;
}

export function clampRange(range: NumericDomain, domain: NumericDomain): NumericDomain {
  const [min, max] = domain;
  const fullSpan = Math.max(max - min, 0);

  if (fullSpan === 0) {
    return [min, max];
  }

  const minWidth = fullSpan * MIN_WINDOW_RATIO;
  let nextStart = Math.max(min, Math.min(max, range[0]));
  let nextEnd = Math.max(min, Math.min(max, range[1]));

  if (nextEnd < nextStart) {
    [nextStart, nextEnd] = [nextEnd, nextStart];
  }

  if (nextEnd - nextStart < minWidth) {
    const mid = (nextStart + nextEnd) * HALF;
    nextStart = Math.max(min, mid - minWidth * HALF);
    nextEnd = Math.min(max, nextStart + minWidth);
    nextStart = Math.max(min, nextEnd - minWidth);
  }

  return [nextStart, nextEnd];
}

export function scaleRange({
  visible,
  domain,
  factor,
  anchorRatio = HALF,
}: {
  readonly visible: NumericDomain;
  readonly domain: NumericDomain;
  readonly factor: number;
  readonly anchorRatio?: number | undefined;
}): NumericDomain {
  const [min, max] = domain;
  const currentSpan = visible[1] - visible[0];
  const fullSpan = max - min;

  if (fullSpan <= 0 || !Number.isFinite(factor) || factor <= 0) {
    return domain;
  }

  const nextSpan = Math.min(fullSpan, Math.max(fullSpan * MIN_WINDOW_RATIO, currentSpan * factor));
  const anchor = visible[0] + currentSpan * anchorRatio;
  let nextStart = anchor - nextSpan * anchorRatio;
  let nextEnd = nextStart + nextSpan;

  if (nextStart < min) {
    nextStart = min;
    nextEnd = Math.min(max, min + nextSpan);
  }

  if (nextEnd > max) {
    nextEnd = max;
    nextStart = Math.max(min, max - nextSpan);
  }

  return [nextStart, nextEnd];
}

export function zoomRange({
  visible,
  domain,
  direction,
  anchorRatio = HALF,
}: {
  readonly visible: NumericDomain;
  readonly domain: NumericDomain;
  readonly direction: 'in' | 'out';
  readonly anchorRatio?: number | undefined;
}): NumericDomain {
  const factor = direction === 'in' ? ZOOM_BUTTON_FACTOR : 1 / ZOOM_BUTTON_FACTOR;

  return scaleRange({ visible, domain, factor, anchorRatio });
}

export function panRange({
  visible,
  domain,
  direction,
}: {
  readonly visible: NumericDomain;
  readonly domain: NumericDomain;
  readonly direction: 'left' | 'right';
}): NumericDomain {
  const span = visible[1] - visible[0];
  const delta = span * PAN_RATIO * (direction === 'left' ? -1 : 1);

  return shiftRange({ visible, domain, delta });
}

export function shiftRange({
  visible,
  domain,
  delta,
}: {
  readonly visible: NumericDomain;
  readonly domain: NumericDomain;
  readonly delta: number;
}): NumericDomain {
  const [min, max] = domain;
  const span = visible[1] - visible[0];
  let nextStart = visible[0] + delta;
  let nextEnd = nextStart + span;

  if (nextStart < min) {
    nextStart = min;
    nextEnd = Math.min(max, min + span);
  }

  if (nextEnd > max) {
    nextEnd = max;
    nextStart = Math.max(min, max - span);
  }

  return [nextStart, nextEnd];
}

export function fitSpanRange(span: TraceSpan, domain: NumericDomain): NumericDomain {
  const [min, max] = domain;
  const fullSpan = max - min;
  const rawWidth = Math.max(span.end - span.start, fullSpan * MIN_WINDOW_RATIO);
  const pad = rawWidth * FIT_PAD_RATIO;

  return clampRange([span.start - pad, span.end + pad], domain);
}

const ANCESTOR_DEPTH_MAX = 32;

function ancestorIds(startId: string, byId: ReadonlyMap<string, TraceSpan>): ReadonlyArray<string> {
  let cursor = byId.get(startId)?.parentId;

  return Array.from({ length: ANCESTOR_DEPTH_MAX }, () => {
    if (cursor === undefined) {
      return null;
    }

    const current = cursor;
    cursor = byId.get(current)?.parentId;

    return current;
  }).filter((id) => id !== null);
}

export function computeRelatedIds(
  selectedId: string | null | undefined,
  spans: ReadonlyArray<TraceSpan>,
  links?: ReadonlyArray<TraceLink>,
): ReadonlySet<string> | undefined {
  if (selectedId === null || selectedId === undefined) {
    return undefined;
  }

  const byId = new Map(spans.map((span) => [span.id, span]));
  const selected = byId.get(selectedId);

  if (selected === undefined) {
    return undefined;
  }

  const ancestors = ancestorIds(selected.id, byId);
  const direct = selected.relatedIds ?? [];

  const linked = (links ?? []).flatMap((item) => {
    if (item.fromSpanId === selected.id) {
      return [item.toSpanId];
    }

    if (item.toSpanId === selected.id) {
      return [item.fromSpanId];
    }

    return [];
  });

  const connected = spans
    .filter(
      (candidate) =>
        candidate.relatedIds?.includes(selected.id) === true || ancestorIds(candidate.id, byId).includes(selected.id),
    )
    .map((candidate) => candidate.id);

  return new Set<string>([selected.id, ...ancestors, ...direct, ...linked, ...connected]);
}

export type TraceSpanGeometry = { readonly x1: number; readonly x2: number; readonly y: number };

export type TraceLinkGeometry = { readonly path: string; readonly arrowPath: string };

function rightArrowPath(tipX: number, tipY: number): string {
  const baseX = tipX - LINK_ARROW_LENGTH;

  return `M ${baseX} ${tipY - LINK_ARROW_HALF_WIDTH} L ${tipX} ${tipY} L ${baseX} ${tipY + LINK_ARROW_HALF_WIDTH} Z`;
}

function verticalArrowPath(tipX: number, tipY: number, dirY: 1 | -1): string {
  const baseY = tipY - dirY * LINK_ARROW_LENGTH;

  return `M ${tipX - LINK_ARROW_HALF_WIDTH} ${baseY} L ${tipX} ${tipY} L ${tipX + LINK_ARROW_HALF_WIDTH} ${baseY} Z`;
}

function forwardOrthogonalGeometry({
  fromEnd,
  fromY,
  toStart,
  toY,
}: {
  readonly fromEnd: number;
  readonly fromY: number;
  readonly toStart: number;
  readonly toY: number;
}): TraceLinkGeometry {
  const endX = toStart - LINK_ARROW_LENGTH;
  const dy = toY - fromY;
  const arrowPath = rightArrowPath(toStart, toY);

  if (Math.abs(dy) < 1) {
    return { path: `M ${fromEnd} ${fromY} L ${endX} ${toY}`, arrowPath };
  }

  const dirY: 1 | -1 = dy > 0 ? 1 : -1;
  const horizontalSpan = endX - fromEnd;
  const midX = fromEnd + Math.min(LINK_MID_STEP_MAX, horizontalSpan * HALF);
  const radius = Math.min(LINK_CORNER_RADIUS, Math.abs(dy) * HALF, midX - fromEnd, endX - midX);

  const path = [
    `M ${fromEnd} ${fromY}`,
    `L ${midX - radius} ${fromY}`,
    `Q ${midX} ${fromY} ${midX} ${fromY + dirY * radius}`,
    `L ${midX} ${toY - dirY * radius}`,
    `Q ${midX} ${toY} ${midX + radius} ${toY}`,
    `L ${endX} ${toY}`,
  ].join(' ');

  return { path, arrowPath };
}

function sameRowHopGeometry({
  from,
  to,
}: {
  readonly from: TraceSpanGeometry;
  readonly to: TraceSpanGeometry;
}): TraceLinkGeometry {
  const barHalf = TRACE_BAR_HEIGHT * HALF;
  const topY = from.y - barHalf;
  const targetEdgeY = to.y - barHalf;
  const arrowBaseY = targetEdgeY - LINK_ARROW_LENGTH;
  const targetWidth = Math.max(0, to.x2 - to.x1);
  const targetX = to.x1 + Math.min(LINK_TARGET_OFFSET, targetWidth * HALF);
  const startX = Math.max(Math.min(from.x2, from.x1 + LINK_ANCHOR_INSET), from.x2);
  const hopY = Math.min(topY - LINK_SAME_ROW_HOP, arrowBaseY - LINK_CORNER_RADIUS);
  const dx = targetX - startX;
  const arrowPath = verticalArrowPath(targetX, targetEdgeY, 1);

  if (Math.abs(dx) < ALIGN_EPSILON) {
    return { path: `M ${targetX} ${hopY} L ${targetX} ${arrowBaseY}`, arrowPath };
  }

  const dirX = dx >= 0 ? 1 : -1;
  const radius = Math.min(LINK_CORNER_RADIUS, Math.abs(dx) * HALF, topY - hopY, arrowBaseY - hopY);

  const path = [
    `M ${startX} ${topY}`,
    `L ${startX} ${hopY + radius}`,
    `Q ${startX} ${hopY} ${startX + dirX * radius} ${hopY}`,
    `L ${targetX - dirX * radius} ${hopY}`,
    `Q ${targetX} ${hopY} ${targetX} ${hopY + radius}`,
    `L ${targetX} ${arrowBaseY}`,
  ].join(' ');

  return { path, arrowPath };
}

export function traceLinkGeometry({
  from,
  to,
}: {
  readonly from: TraceSpanGeometry;
  readonly to: TraceSpanGeometry;
}): TraceLinkGeometry {
  const fromEnd = from.x2;
  const fromY = from.y;
  const toStart = to.x1;
  const toY = to.y;

  if (toStart - fromEnd >= LINK_FORWARD_MIN_GAP) {
    return forwardOrthogonalGeometry({ fromEnd, fromY, toStart, toY });
  }

  const dy = toY - fromY;

  if (Math.abs(dy) < 1) {
    return sameRowHopGeometry({ from, to });
  }

  const dirY: 1 | -1 = dy > 0 ? 1 : -1;
  const barHalf = TRACE_BAR_HEIGHT * HALF;
  const sourceEdgeY = fromY + dirY * barHalf;
  const targetEdgeY = toY - dirY * barHalf;
  const arrowBaseY = targetEdgeY - dirY * LINK_ARROW_LENGTH;
  const targetWidth = Math.max(0, to.x2 - toStart);
  const targetX = toStart + Math.min(LINK_TARGET_OFFSET, targetWidth * HALF);
  const anchorMinX = Math.min(fromEnd, from.x1 + LINK_ANCHOR_INSET);
  const anchorX = Math.max(anchorMinX, Math.min(fromEnd, targetX));
  const arrowPath = verticalArrowPath(targetX, targetEdgeY, dirY);
  const dx = targetX - anchorX;

  if (Math.abs(dx) < ALIGN_EPSILON) {
    return { path: `M ${anchorX} ${sourceEdgeY} L ${targetX} ${arrowBaseY}`, arrowPath };
  }

  if (targetX > fromEnd) {
    const horizLen = targetX - fromEnd;
    const vertLen = Math.abs(arrowBaseY - fromY);
    const radius = Math.min(LINK_CORNER_RADIUS, horizLen, vertLen);

    const path = [
      `M ${fromEnd} ${fromY}`,
      `L ${targetX - radius} ${fromY}`,
      `Q ${targetX} ${fromY} ${targetX} ${fromY + dirY * radius}`,
      `L ${targetX} ${arrowBaseY}`,
    ].join(' ');

    return { path, arrowPath };
  }

  const dirX = dx >= 0 ? 1 : -1;
  const vertSpan = Math.abs(arrowBaseY - sourceEdgeY);
  const radius = Math.min(LINK_CORNER_RADIUS, vertSpan * HALF, Math.abs(dx) * HALF);
  const midY = (sourceEdgeY + arrowBaseY) * HALF;

  const path = [
    `M ${anchorX} ${sourceEdgeY}`,
    `L ${anchorX} ${midY - dirY * radius}`,
    `Q ${anchorX} ${midY} ${anchorX + dirX * radius} ${midY}`,
    `L ${targetX - dirX * radius} ${midY}`,
    `Q ${targetX} ${midY} ${targetX} ${midY + dirY * radius}`,
    `L ${targetX} ${arrowBaseY}`,
  ].join(' ');

  return { path, arrowPath };
}

function packSingleLane({
  lane,
  spans,
  minExtent,
}: {
  readonly lane: TraceLane;
  readonly spans: ReadonlyArray<TraceSpan>;
  readonly minExtent: number;
}): { readonly entries: ReadonlyArray<readonly [string, number]>; readonly rowCount: number } {
  const laneSpans = spans
    .filter((span) => span.laneId === lane.id)
    .map((span) => ({
      id: span.id,
      track: lane.id,
      start: span.start,
      end: Math.max(span.end, span.start + minExtent),
    }));

  const packed = stackSpans(laneSpans);
  const entries = [...packed.entries()].map(([id, placement]) => [id, placement.lane] as const);
  const maxRow = Math.max(0, ...entries.map(([, row]) => row));

  return { entries, rowCount: laneSpans.length === 0 ? 1 : maxRow + 1 };
}

export function packLaneSpans({
  lanes,
  spans,
  minExtent,
}: {
  readonly lanes: ReadonlyArray<TraceLane>;
  readonly spans: ReadonlyArray<TraceSpan>;
  readonly minExtent: number;
}): { readonly rowBySpanId: ReadonlyMap<string, number>; readonly rowCountByLane: ReadonlyArray<number> } {
  const perLane = lanes.map((lane) => packSingleLane({ lane, spans, minExtent }));
  const rowBySpanId = new Map<string, number>(perLane.flatMap((item) => item.entries));
  const rowCountByLane = perLane.map((item) => item.rowCount);

  return { rowBySpanId, rowCountByLane };
}
