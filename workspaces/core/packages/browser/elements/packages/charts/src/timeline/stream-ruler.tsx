import * as stylex from '@stylexjs/stylex';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { colors, typography } from '../../../foundations/src/tokens.stylex.ts';
import { layoutStreamRuler, placeRulerLabels } from './stream-ruler-layout.ts';
import type { StreamRulerInput, StreamRulerLayout } from './stream-ruler-layout.ts';

export const STREAM_RULER_HEIGHT = 50;

const styles = stylex.create({
  ruler: {
    display: 'block',
    overflow: 'hidden',
    fontSize: typography.captionSize,
    fontFamily: typography.fontFamily,
    fontWeight: typography.regularWeight,
    fill: colors.muted,
  },
  tick: { stroke: colors.line },
});

export function useStreamRuler({ domain, width, locale, timeZone }: StreamRulerInput): StreamRulerLayout {
  const [start, end] = domain;

  return useMemo(
    () => layoutStreamRuler({ domain: [start, end], width, locale, timeZone }),
    [start, end, width, locale, timeZone],
  );
}

type StreamRulerProps = { readonly ruler: StreamRulerLayout };

export function StreamRuler({ ruler }: StreamRulerProps): ReactNode {
  const element = useRef<SVGSVGElement>(null);
  const [font, setFont] = useState('');

  const context = useMemo(
    () => (typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d')),
    [],
  );

  useLayoutEffect(() => {
    const svg = element.current;

    if (svg === null) {
      return;
    }

    const computed = getComputedStyle(svg);

    setFont(
      computed.font === '' ? [computed.fontWeight, computed.fontSize, computed.fontFamily].join(' ') : computed.font,
    );
  }, []);

  const { groups, ticks, zone, width } = ruler;

  function measure(label: string): number {
    if (context === null || font === '') {
      return label.length * 8;
    }

    context.font = font;

    return context.measureText(label).width;
  }

  const headings = placeRulerLabels({ ticks: groups, width: width - measure(zone) - 12, measure, align: 'group' });
  const labels = placeRulerLabels({ ticks, width, measure, align: 'tick' });

  return (
    <svg
      ref={element}
      role="img"
      aria-label={`Time axis in ${ruler.timeZone}`}
      width="100%"
      height={STREAM_RULER_HEIGHT}
      {...stylex.props(styles.ruler)}
    >
      {headings.map(({ x, label, time }) => (
        <text key={time} x={x} y={17}>
          {label}
        </text>
      ))}
      <text x={Math.max(0, width - 8)} y={17} textAnchor="end">
        {zone}
      </text>
      {labels.map(({ x, label, time }) => (
        <text key={time} x={x} y={37}>
          {label}
        </text>
      ))}
      {ticks.map(({ x, time }) => (
        <line key={time} x1={x} x2={x} y1={43} y2={STREAM_RULER_HEIGHT} {...stylex.props(styles.tick)} />
      ))}
    </svg>
  );
}
