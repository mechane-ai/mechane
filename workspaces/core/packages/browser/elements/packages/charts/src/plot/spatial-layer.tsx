import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import type { ChartTone } from '../../../foundations/src/chart-tones.ts';
import { colors } from '../../../foundations/src/tokens.stylex.ts';
import { chartStyles } from '../chart-theme.ts';
import { Chart, ChartPlot, plotLabel } from '../chart.tsx';
import { locateNearest } from './locate.ts';
import { linePath } from './path.ts';
import { plotBox } from './plot-layout.ts';
import { BandMark, LabelMark, LineMark, RingMark, RuleMark, SymbolMark } from './plot-marks.tsx';
import type { SymbolShape } from './plot-marks.tsx';
import { PlotClip } from './plot-surface.tsx';
import { linearTicks } from './ticks.ts';

type Bounds = readonly [number, number, number, number];

export type SpatialLayerProps = {
  readonly label: string;
  readonly origin?: { readonly x: number; readonly y: number; readonly label: string } | undefined;
  readonly destination?: readonly [number, number] | undefined;
  readonly bounds: Bounds;
  readonly locale: string;
  readonly isDense: boolean;
  readonly isCompact?: boolean;
  readonly tone: ChartTone;
  readonly shape: SymbolShape;
  readonly regions: ReadonlyArray<{ readonly label: string; readonly bounds: Bounds }>;
  readonly points: ReadonlyArray<{
    readonly id: string;
    readonly label?: string;
    readonly x: number;
    readonly y: number;
    readonly trail: ReadonlyArray<readonly [number, number]>;
  }>;
  readonly onSelectedChange?: ((id: string) => void) | undefined;
  readonly showTrails?: boolean;
  readonly selected?: string | null | undefined;
};

const styles = stylex.create({
  surface: { margin: 0, minWidth: 0 },
  plane: { display: 'block', width: '100%', height: 'auto', backgroundColor: colors.surface, overflow: 'hidden' },
});

const inset = 36;

/** A fixed camera in screen coordinates. Preserve distances on both axes and clip paths outside the camera. */
export function SpatialLayer({
  label,
  bounds,
  regions,
  points,
  tone,
  shape,
  selected,
  origin,
  locale,
  isDense,
  isCompact = false,
  showTrails = true,
  destination,
  onSelectedChange,
}: SpatialLayerProps): ReactNode {
  const [left, top, right, bottom] = bounds;
  const width = isCompact ? 246 : 480;
  const height = Math.min(440, Math.max(140, Math.round(((width - inset * 2) * (bottom - top)) / (right - left) + 44)));
  const format = new Intl.NumberFormat(locale, { maximumSignificantDigits: 6 });
  const scale = Math.min((width - inset * 2) / (right - left), (height - 44) / (bottom - top));

  function x(value: number) {
    return width / 2 + (value - (left + right) / 2) * scale;
  }

  function y(value: number) {
    return height / 2 + (value - (top + bottom) / 2) * scale;
  }

  const box = plotBox({
    width,
    height,
    margins: { left: x(left), right: width - x(right), top: y(top), bottom: height - y(bottom) },
  });

  const source = points.find((point) => point.id === selected);

  function drawing(inspected: string | null) {
    return (
      <svg
        role="img"
        aria-label={label}
        width={width}
        height={height}
        viewBox={`0 0 ${width} ${height}`}
        {...stylex.props(styles.plane)}
      >
        {linearTicks([left, right], isCompact ? 3 : 5).map((value) => (
          <g key={value}>
            <line x1={x(value)} x2={x(value)} y1={y(top)} y2={y(bottom)} {...stylex.props(chartStyles.grid)} />
            <LabelMark x={x(value)} y={y(bottom) + 16} anchor="middle">
              {format.format(value)}
            </LabelMark>
          </g>
        ))}
        {linearTicks([top, bottom], Math.max(2, Math.floor(height / 60))).map((value) => (
          <g key={value}>
            <LabelMark x={x(left) - 6} y={y(value) + 4} anchor="end">
              {format.format(value)}
            </LabelMark>
            <line x1={x(left)} x2={x(right)} y1={y(value)} y2={y(value)} {...stylex.props(chartStyles.grid)} />
          </g>
        ))}
        <PlotClip box={box}>
          {regions.map((region) => {
            const [xmin, ymin, xmax, ymax] = region.bounds;
            const path = `M${x(xmin)},${y(ymin)}H${x(xmax)}V${y(ymax)}H${x(xmin)}Z`;

            return (
              <g key={JSON.stringify(region)}>
                <BandMark d={path} tone={tone} />
                <LineMark d={path} tone={tone} stroke="dashed" />
                <LabelMark x={x(xmin)} y={y(ymin) - 6}>
                  {region.label}
                </LabelMark>
              </g>
            );
          })}
          {origin !== undefined && (
            <g>
              <SymbolMark shape={shape} x={x(origin.x)} y={y(origin.y)} tone={tone} radius={7} isHollow />
              <LabelMark x={x(origin.x)} y={y(origin.y) - 13} anchor="middle">
                {origin.label}
              </LabelMark>
            </g>
          )}
          {destination !== undefined && source !== undefined && (
            <g>
              <RuleMark
                x1={x(source.x)}
                y1={y(source.y)}
                x2={x(destination[0])}
                y2={y(destination[1])}
                stroke="dashed"
                tone={tone}
              />
              <RingMark x={x(destination[0])} y={y(destination[1])} />
            </g>
          )}
          {showTrails &&
            points.map((point) =>
              point.trail.length < 2 ? null : (
                <LineMark
                  key={point.id}
                  d={linePath(point.trail.map(([xmin, ymin]) => ({ x: x(xmin), y: y(ymin) })))}
                  tone={tone}
                  emphasis={point.id === selected ? 'normal' : 'receded'}
                />
              ),
            )}
          {points.map((point) => (
            <SymbolMark
              key={point.id}
              mark={point.id}
              x={x(point.x)}
              y={y(point.y)}
              tone={tone}
              shape={shape}
              radius={isDense ? 2.5 : 5}
              isSelected={point.id === selected}
              isInspected={point.id === inspected}
              emphasis={selected !== null && selected !== undefined && selected !== point.id ? 'receded' : 'normal'}
            />
          ))}
        </PlotClip>
      </svg>
    );
  }

  if (onSelectedChange === undefined) {
    return drawing(null);
  }

  const visible = points.filter((point) => {
    const isInsideX = point.x >= left && point.x <= right;

    return isInsideX && point.y >= top && point.y <= bottom;
  });

  const marks = visible.map((point) => ({ id: point.id, x: x(point.x), y: y(point.y) }));
  const items = visible.map((point) => ({ id: point.id, label: point.label ?? point.id }));

  return (
    <Chart
      items={items}
      selected={selected}
      onSelect={onSelectedChange}
      arrows="both"
      locate={locateNearest({ marks, width, height, maxDistance: 16 })}
      render={(props, { inspected }) => (
        <figure {...props} {...stylex.props(styles.surface)}>
          <ChartPlot role="group" aria-label={plotLabel({ title: label, marks: 'actors', isSelectable: true })}>
            {drawing(inspected)}
          </ChartPlot>
        </figure>
      )}
    />
  );
}
