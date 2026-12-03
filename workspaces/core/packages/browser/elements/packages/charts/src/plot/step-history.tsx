import * as stylex from '@stylexjs/stylex';
import { memo } from 'react';
import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { linePath } from './path.ts';
import { LineMark } from './plot-marks.tsx';
import { columnExtent, continuousScale } from './scale.ts';

type HistorySeries = {
  readonly id: string;
  readonly tone: ChartTone;
  readonly values: ReadonlyArray<readonly [number, number]>;
};

const styles = stylex.create({ svg: { width: '100%', height: '100%', display: 'block' } });
const width = 640;
const height = 56;
const padding = 3;

type Sample = readonly [tick: number, value: number];

const samplesPerColumn = 4;

/** A dense pixel column keeps its entry, exit and both extrema in their measured order. */
function visibleSamples(values: ReadonlyArray<Sample>, first: number, last: number): ReadonlyArray<Sample> {
  if (values.length <= width * samplesPerColumn) {
    return values;
  }

  const buckets = new Map<number, { first: Sample; low: Sample; high: Sample; last: Sample }>();

  for (const sample of values) {
    const column = Math.floor(((sample[0] - first) * width) / (last - first));
    const bucket = buckets.get(column);

    if (bucket === undefined) {
      buckets.set(column, { first: sample, low: sample, high: sample, last: sample });
    } else {
      if (sample[1] < bucket.low[1]) {
        bucket.low = sample;
      }

      if (sample[1] > bucket.high[1]) {
        bucket.high = sample;
      }

      bucket.last = sample;
    }
  }

  return [...buckets.values()].flatMap(({ first: entry, low, high, last: exit }) =>
    [...new Set([entry, low, high, exit])].toSorted((left, right) => left[0] - right[0]),
  );
}

/** A scrubber backdrop with bounded path complexity. Holds each measurement until its next change. */
export const StepHistory = memo(
  ({
    series,
    first,
    last,
  }: {
    readonly series: ReadonlyArray<HistorySeries>;
    readonly first: number;
    readonly last: number;
  }) => {
    if (first === last) {
      return null;
    }

    const visible = series.map((item) => ({ ...item, values: visibleSamples(item.values, first, last) }));
    const observed = visible.flatMap((item) => item.values.map(([, value]) => value));

    const domain = columnExtent(observed);

    if (domain === undefined) {
      return null;
    }

    const [minimum, maximum] = domain;
    const x = continuousScale({ domain: [first, last], range: [0, width] });

    const y = continuousScale({
      domain: minimum === maximum ? [minimum - 1, maximum + 1] : [minimum, maximum],
      range: [height - padding, padding],
    });

    return (
      <svg aria-hidden viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" {...stylex.props(styles.svg)}>
        {visible.map((item) => {
          const points = item.values.map(([tick, value]) => ({ x: x.position(tick), y: y.position(value) }));
          const end = points.at(-1);

          if (end === undefined) {
            return null;
          }

          return <LineMark key={item.id} tone={item.tone} d={linePath([...points, { x: width, y: end.y }], 'step')} />;
        })}
      </svg>
    );
  },
);
