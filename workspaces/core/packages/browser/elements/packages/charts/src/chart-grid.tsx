import * as stylex from '@stylexjs/stylex';
import { useId } from 'react';
import type { ReactNode } from 'react';
import type { ChartTone } from '../../foundations/src/chart-tones.ts';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { ChartLink } from './chart-link.tsx';
import type { ChartLinkProps } from './chart-link.tsx';
import { ToneScope } from './figure/tone-scope.tsx';

export type ChartGridLayout = 'auto' | '2-up' | 'hero-aside' | '3-up';

export type ChartGridProps = Omit<ChartLinkProps, 'children'> & {
  readonly title?: string | undefined;
  readonly description?: string | undefined;
  /** Responsive layout preset (`2-up`, `hero-aside`, `3-up`) or `auto` panel fitting (default). */
  readonly layout?: ChartGridLayout | undefined;
  /** The narrowest a panel may be in CSS pixels when `layout="auto"`. */
  readonly minPanelWidth?: number | undefined;
  /** Every series, model or run the panels draw, so each keeps one hue in every panel. */
  readonly ids?: ReadonlyArray<string> | undefined;
  readonly tones?: Readonly<Record<string, ChartTone>> | undefined;
  /** The figures, one per panel. */
  readonly children: ReactNode;
};

const DEFAULT_PANEL_WIDTH = 320;
const narrowGrid = '@container chart-grid (max-width: 840px)';
const mediumGrid = '@container chart-grid (max-width: 1120px)';

const styles = stylex.create({
  container: { containerType: 'inline-size', containerName: 'chart-grid', minWidth: 0 },
  grid: { display: 'grid', gap: spacing.lg, minWidth: 0, margin: 0, padding: 0, borderWidth: 0 },
  heading: { display: 'grid', gap: spacing.xs, minWidth: 0 },
  title: {
    margin: 0,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.inputSize,
    fontWeight: typography.strongWeight,
    lineHeight: typography.bodyLineHeight,
  },
  description: {
    margin: 0,
    color: colors.muted,
    fontFamily: typography.fontFamily,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  panelsAuto: (minimum: number) => ({
    display: 'grid',
    gridTemplateColumns: `repeat(auto-fit, minmax(min(${minimum}px, 100%), 1fr))`,
    columnGap: spacing.lg,
    rowGap: spacing.xl,
    alignItems: 'start',
    minWidth: 0,
  }),
  panelsPreset: { display: 'grid', gap: spacing.xl, alignItems: 'stretch', minWidth: 0 },
  twoUp: { gridTemplateColumns: { default: 'repeat(2, minmax(0, 1fr))', [narrowGrid]: 'minmax(0, 1fr)' } },
  heroAside: { gridTemplateColumns: { default: 'minmax(0, 1.5fr) minmax(0, 1fr)', [narrowGrid]: 'minmax(0, 1fr)' } },
  threeUp: {
    gridTemplateColumns: {
      default: 'repeat(3, minmax(0, 1fr))',
      [mediumGrid]: 'repeat(2, minmax(0, 1fr))',
      [narrowGrid]: 'minmax(0, 1fr)',
    },
  },
});

const presetStyles = { '2-up': styles.twoUp, 'hero-aside': styles.heroAside, '3-up': styles.threeUp } satisfies Record<
  Exclude<ChartGridLayout, 'auto'>,
  stylex.StyleXStyles
>;

/**
 * Figures side by side as one coordinated comparison. Shares one inspection (`ChartLink`) and one `ToneScope`, and
 * supports both responsive presets (`2-up`, `hero-aside`, `3-up`) and fluid auto-fit panels.
 */
export function ChartGrid({
  title,
  description,
  layout = 'auto',
  minPanelWidth = DEFAULT_PANEL_WIDTH,
  ids = [],
  tones,
  children,
  ...link
}: ChartGridProps): ReactNode {
  const titleId = useId();

  const panelStyle =
    layout === 'auto'
      ? stylex.props(styles.panelsAuto(minPanelWidth))
      : stylex.props(styles.panelsPreset, presetStyles[layout]);

  const hasTitle = title !== undefined;
  const hasDescription = description !== undefined;

  const titleNode = hasTitle ? (
    <p id={titleId} {...stylex.props(styles.title)}>
      {title}
    </p>
  ) : null;

  const descriptionNode = hasDescription ? <p {...stylex.props(styles.description)}>{description}</p> : null;

  const headingNode =
    hasTitle || hasDescription ? (
      <div {...stylex.props(styles.heading)}>
        {titleNode}
        {descriptionNode}
      </div>
    ) : null;

  return (
    <div data-mechane-surface="charts" {...stylex.props(styles.container)}>
      <section {...(hasTitle && { 'aria-labelledby': titleId })} {...stylex.props(styles.grid)}>
        {headingNode}
        <ToneScope ids={ids} tones={tones}>
          <ChartLink {...link}>
            <div {...panelStyle}>{children}</div>
          </ChartLink>
        </ToneScope>
      </section>
    </div>
  );
}
