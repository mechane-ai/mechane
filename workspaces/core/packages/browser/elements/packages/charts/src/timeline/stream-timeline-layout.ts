import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { continuousScale } from '../plot/scale.ts';
import type { ContinuousScale, NumericDomain } from '../plot/scale.ts';

export type StreamTimelineMark = {
  readonly id: string;
  readonly label: string;
  readonly href: string;
  readonly start: number;
  readonly end?: number | undefined;
  readonly tone?: ChartTone | undefined;
};

type PositionedMark = { readonly mark: StreamTimelineMark; readonly startPx: number; readonly endPx: number };

export type StreamMarkGroup = {
  readonly hitStartPx: number;
  readonly hitEndPx: number;
  readonly marks: ReadonlyArray<PositionedMark>;
};

export const STREAM_TARGET_SIZE_PX = 44;
export const STREAM_DIAMOND_SIZE_PX = 16;
const HALF = 0.5;

type ScaleInput = { readonly domain: NumericDomain; readonly widthPx: number };

function streamScale({ domain, widthPx }: ScaleInput): ContinuousScale {
  const insetPx = Math.min(STREAM_TARGET_SIZE_PX, widthPx) * HALF;

  return continuousScale({ domain, range: [insetPx, widthPx - insetPx] });
}

type StreamTimePositionInput = ScaleInput & { readonly timestamp: number };

export function streamTimePosition({ timestamp, domain, widthPx }: StreamTimePositionInput): number {
  const scale = streamScale({ domain, widthPx });

  return scale.position(timestamp);
}

type MarkTarget = PositionedMark & { readonly hitStartPx: number; readonly hitEndPx: number };

type TargetRun = { readonly hitEndPx: number; readonly targets: ReadonlyArray<MarkTarget> };

function partitionTargets({ hitEndPx, targets }: TargetRun): ReadonlyArray<StreamMarkGroup> {
  const first = targets[0];

  if (first === undefined) {
    return [];
  }

  const hitStartPx = first.hitStartPx;

  const edges = targets
    .flatMap((target) => [target.hitStartPx, target.hitEndPx])
    .toSorted((left, right) => left - right);

  // A long interval can have its own link on either side of a cluster inside it.
  function* boundaries(): Generator<number> {
    const cursor = { left: hitStartPx };

    yield cursor.left;

    for (const edge of edges) {
      const cut = Math.max(edge, cursor.left + STREAM_TARGET_SIZE_PX);

      if (edge > cursor.left && cut <= hitEndPx - STREAM_TARGET_SIZE_PX) {
        yield cut;
        cursor.left = cut;
      }
    }
  }

  const cuts = Array.from(boundaries());

  const regions = cuts.map((left, index) => {
    const right = cuts[index + 1] ?? hitEndPx;

    const marks = targets.filter(({ mark, startPx, endPx }) => {
      // A diamond straddling the boundary is reachable from both sides.
      const radiusPx = mark.end === undefined ? STREAM_DIAMOND_SIZE_PX * HALF : 0;

      if (startPx === endPx && radiusPx === 0) {
        return startPx >= left && startPx <= right;
      }

      return startPx - radiusPx < right && endPx + radiusPx > left;
    });

    return { hitStartPx: left, marks };
  });

  const changes = regions.filter(({ marks }, index) => {
    const previous = regions[index - 1];

    return (
      previous === undefined ||
      marks.length !== previous.marks.length ||
      marks.some((member, memberIndex) => member !== previous.marks[memberIndex])
    );
  });

  return changes
    .map((group, index) => ({ ...group, hitEndPx: changes[index + 1]?.hitStartPx ?? hitEndPx }))
    .filter((group) => group.marks.length > 0);
}

type LayoutStreamMarksInput = ScaleInput & { readonly marks: ReadonlyArray<StreamTimelineMark> };

export function layoutStreamMarks({ marks, domain, widthPx }: LayoutStreamMarksInput): ReadonlyArray<StreamMarkGroup> {
  const scale = streamScale({ domain, widthPx });
  const visible = marks.filter((mark) => mark.start <= domain[1] && (mark.end ?? mark.start) >= domain[0]);

  const targets = visible
    .map((mark) => {
      const startPx = scale.position(mark.start);
      const endPx = scale.position(mark.end ?? mark.start);
      const paddingPx = Math.max(0, STREAM_TARGET_SIZE_PX - (endPx - startPx)) * HALF;

      return {
        mark,
        startPx,
        endPx,
        hitStartPx: Math.max(0, startPx - paddingPx),
        hitEndPx: Math.min(widthPx, endPx + paddingPx),
      };
    })
    .toSorted((left, right) => left.hitStartPx - right.hitStartPx);

  function* connectedRuns(): Generator<TargetRun> {
    const cursor = { firstIndex: 0, right: 0 };

    for (const [index, target] of targets.entries()) {
      if (index > 0 && target.hitStartPx >= cursor.right) {
        yield { targets: targets.slice(cursor.firstIndex, index), hitEndPx: cursor.right };
        cursor.firstIndex = index;
      }

      cursor.right = Math.max(cursor.right, target.hitEndPx);
    }

    yield { targets: targets.slice(cursor.firstIndex), hitEndPx: cursor.right };
  }

  return Array.from(connectedRuns()).flatMap((run) => partitionTargets(run));
}
