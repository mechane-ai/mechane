import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { continuousScale } from '../plot/scale.ts';
import type { NumericDomain } from '../plot/scale.ts';

export type StreamSourceLink = { readonly id: string; readonly href: string; readonly label: string };

type BaseMark = StreamSourceLink & {
  readonly displayLabel?: string | undefined;
  readonly start: number;
  readonly tone?: ChartTone | undefined;
};

export type StreamTimelineMark = BaseMark &
  (
    | { readonly end?: undefined; readonly startSource?: undefined }
    | { readonly end: number; readonly startSource?: StreamSourceLink | undefined }
  );

export type StreamTimelineSource = StreamSourceLink & { readonly start: number; readonly end?: number | undefined };

type Range = { readonly left: number; readonly right: number };
type MarkTarget = Range & { readonly sources: ReadonlyArray<StreamTimelineSource> };

type Glyph = Range & { readonly mark: StreamTimelineMark };

export const STREAM_TARGET_SIZE_PX = 44;
const LABEL_GAP_PX = 8;
const ESTIMATED_LETTER_PX = 7;
const HALF = 0.5;

type LayoutInput = {
  readonly marks: ReadonlyArray<StreamTimelineMark>;
  readonly domain: NumericDomain;
  readonly widthPx: number;
  readonly rowTitle: string;
};

function hitRange(left: number, right: number, width: number): Range {
  const extent = Math.min(width, Math.max(STREAM_TARGET_SIZE_PX, right - left));
  const start = Math.max(0, Math.min(width - extent, (left + right - extent) * HALF));

  return { left: start, right: start + extent };
}

function targetsForGlyph(glyph: Glyph, width: number, windowStart: number): ReadonlyArray<MarkTarget> {
  const { mark, left, right } = glyph;
  const range = hitRange(left, right, width);

  if (mark.startSource === undefined || mark.start < windowStart || mark.startSource.href === mark.href) {
    return [{ ...range, sources: [mark] }];
  }

  const launch = { ...mark.startSource, start: mark.start };
  const launchRange = hitRange(left, left, width);

  if (right - launchRange.right < STREAM_TARGET_SIZE_PX) {
    return [{ ...range, sources: [launch, mark] }];
  }

  return [
    { ...launchRange, sources: [launch] },
    { left: launchRange.right, right, sources: [mark] },
  ];
}

function partitionRun(targets: ReadonlyArray<MarkTarget>, left: number, right: number): ReadonlyArray<MarkTarget> {
  // Leave a full touch target on either side of each split inside a cluster.
  function* boundaries(): Generator<number> {
    let previous = left;
    yield left;
    const edges = targets.flatMap((target) => [target.left, target.right]).toSorted((first, second) => first - second);

    for (const edge of edges) {
      const cut = Math.max(edge, previous + STREAM_TARGET_SIZE_PX);

      if (edge > previous && cut <= right - STREAM_TARGET_SIZE_PX) {
        previous = cut;
        yield cut;
      }
    }
  }

  const cuts = Array.from(boundaries());

  const regions = cuts.map((start, index) => {
    const end = cuts[index + 1] ?? right;

    const members = targets
      .filter((target) => target.left < end && target.right > start)
      .flatMap((target) => target.sources.map((source) => [source.href, source] as const));

    return { left: start, sources: Array.from(new Map(members).values()) };
  });

  const changes = regions.filter(({ sources }, index) => {
    const previous = regions[index - 1]?.sources;

    return (
      previous?.length !== sources.length ||
      sources.some((source, memberIndex) => source.id !== previous[memberIndex]?.id)
    );
  });

  return changes.map((group, index) => ({ ...group, right: changes[index + 1]?.left ?? right }));
}

function* sourceGroups(targets: ReadonlyArray<MarkTarget>): Generator<MarkTarget> {
  const sorted = targets.toSorted((first, second) => first.left - second.left);
  const run = { from: 0, left: 0, right: 0 };

  for (const [index, target] of sorted.entries()) {
    if (index === 0 || target.left >= run.right) {
      if (index > 0) {
        yield* partitionRun(sorted.slice(run.from, index), run.left, run.right);
      }

      run.from = index;
      run.left = target.left;
    }

    run.right = Math.max(run.right, target.right);
  }

  if (sorted.length > 0) {
    yield* partitionRun(sorted.slice(run.from), run.left, run.right);
  }
}

type Caption = Range & { readonly text: string; readonly isLeading: boolean };
type CaptionSpace = { readonly leftLimit: number; readonly rightLimit: number; readonly group: MarkTarget };

function rangeWidth(range: Range): number {
  return range.right - range.left;
}

function fitCaption(glyph: Glyph, text: string, { group, leftLimit, rightLimit }: CaptionSpace): Caption | undefined {
  const inside = {
    left: Math.max(glyph.left, group.left) + LABEL_GAP_PX,
    right: Math.min(glyph.right, group.right) - LABEL_GAP_PX,
  };

  const trailing = { left: Math.max(leftLimit, glyph.right + LABEL_GAP_PX), right: rightLimit - LABEL_GAP_PX };
  const leading = { left: leftLimit + LABEL_GAP_PX, right: Math.min(rightLimit, glyph.left - LABEL_GAP_PX) };
  const options = [inside, trailing, leading];
  const textWidth = text.length * ESTIMATED_LETTER_PX;

  const place =
    options.find((range) => rangeWidth(range) >= textWidth) ??
    options.toSorted((first, second) => rangeWidth(second) - rangeWidth(first))[0];

  if (place === undefined || place.right <= place.left) {
    return undefined;
  }

  const isLeading = place === leading;
  const left = isLeading ? Math.max(place.left, place.right - textWidth) : place.left;

  return { left, right: Math.min(place.right, left + textWidth + LABEL_GAP_PX), text, isLeading };
}

function markCaptions(
  glyphs: ReadonlyArray<Glyph>,
  groups: ReadonlyArray<MarkTarget>,
  { widthPx, rowTitle }: LayoutInput,
) {
  // Give the longest bar the stream name. At equal lengths the most recent report wins.
  const byPreference = glyphs.toSorted((first, second) => {
    const byWidth = rangeWidth(first) - rangeWidth(second);

    return byWidth === 0 ? first.right - second.right : byWidth;
  });

  const titles = new Map(byPreference.map((glyph) => [glyph.mark.displayLabel ?? rowTitle, glyph]));

  const groupBySource = new Map(
    Array.from(groups.entries())
      .toSorted(([, first], [, second]) => rangeWidth(first) - rangeWidth(second))
      .flatMap(([index, group]) => group.sources.map((source) => [source.href, index] as const)),
  );

  const proposals = Array.from(titles).flatMap(([text, glyph]) => {
    const index = groupBySource.get(glyph.mark.href);

    return index === undefined ? [] : [{ index, text, glyph }];
  });

  return new Map(
    Array.from(Map.groupBy(proposals, (proposal) => proposal.index)).flatMap(([index, candidates]) => {
      const group = groups[index];
      const selected = candidates.at(-1);

      if (group === undefined || selected === undefined) {
        return [];
      }

      const before = groups[index - 1];
      const after = groups[index + 1];
      const leftLimit = before === undefined ? 0 : (before.right + group.left) * HALF;
      const rightLimit = after === undefined ? widthPx : (group.right + after.left) * HALF;
      const text = candidates.length === 1 ? selected.text : rowTitle;
      const caption = fitCaption(selected.glyph, text, { group, leftLimit, rightLimit });

      return caption === undefined ? [] : [[index, caption] as const];
    }),
  );
}

function nearestSource(marks: ReadonlyArray<StreamTimelineMark>, domain: NumericDomain) {
  return marks
    .map((mark) => {
      const isEarlier = mark.start < domain[0];
      const timestamp = isEarlier ? (mark.end ?? mark.start) : mark.start;
      const distance = isEarlier ? domain[0] - timestamp : timestamp - domain[1];

      return { timestamp, id: isEarlier ? mark.id : (mark.startSource?.id ?? mark.id), distance };
    })
    .toSorted((first, second) => first.distance - second.distance)[0];
}

export function layoutStreamMarks(input: LayoutInput) {
  const { marks, domain, widthPx } = input;
  const scale = continuousScale({ domain, range: [0, widthPx] });

  const glyphs = marks
    .filter((mark) => {
      const end = mark.end ?? mark.start;

      return widthPx > 0 && mark.start <= domain[1] && end >= domain[0];
    })
    .map((mark) => ({ mark, left: scale.position(mark.start), right: scale.position(mark.end ?? mark.start) }));

  const groups = Array.from(sourceGroups(glyphs.flatMap((glyph) => targetsForGlyph(glyph, widthPx, domain[0]))));
  const captions = markCaptions(glyphs, groups, input);

  return {
    glyphs,
    nearest: glyphs.length === 0 ? nearestSource(marks, domain) : undefined,
    groups: groups.map((group, index) => {
      const caption = captions.get(index);

      return {
        ...group,
        caption,
        left: Math.min(group.left, caption?.left ?? group.left),
        right: Math.max(group.right, caption?.right ?? group.right),
        center: (group.left + group.right) * HALF,
      };
    }),
  };
}
