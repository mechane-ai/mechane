import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

const LABEL_WIDTHS = ['10ch', '12ch', '8ch', '11ch'] as const;
const VALUE_WIDTHS = ['65%', '48%', '72%', '55%'] as const;

const styles = stylex.create({
  list: {
    margin: 0,
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.6fr)',
    columnGap: spacing.xl,
    rowGap: spacing.md,
    fontFamily: typography.fontFamily,
    WebkitFontSmoothing: 'antialiased',
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    pointerEvents: 'none',
  },
  vertical: { gridTemplateColumns: 'minmax(0, 1fr)', rowGap: spacing.md },
  item: { display: 'contents' },
  verticalItem: { display: 'flex', flexDirection: 'column', gap: spacing.xxs, minWidth: 0 },
  label: { minWidth: 0, color: colors.muted },
  value: { minWidth: 0, margin: 0, color: colors.ink },
});

export type DetailsPlaceholderProps = {
  /** Number of key/value placeholder rows to reserve. Defaults to 4. */
  readonly rows?: number | undefined;
  /** Matches `Details` two-column grid (`horizontal`, default) or stacked key/value layout (`vertical`). */
  readonly orientation?: 'horizontal' | 'vertical' | undefined;
  /** Optional accessible label describing the loading details block. */
  readonly label?: string | undefined;
};

/** Decorative placeholder matching `Details` key/value geometry while record metadata loads. */
export function DetailsPlaceholder({
  rows = 4,
  orientation = 'horizontal',
  label,
}: DetailsPlaceholderProps): ReactNode {
  const isVertical = orientation === 'vertical';

  return (
    <dl aria-hidden inert aria-label={label} {...stylex.props(styles.list, isVertical && styles.vertical)}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={`detail-placeholder-${index}`} {...stylex.props(isVertical ? styles.verticalItem : styles.item)}>
          <dt {...stylex.props(styles.label)}>
            <SkeletonText width={LABEL_WIDTHS[index % LABEL_WIDTHS.length] ?? '10ch'} />
          </dt>
          <dd {...stylex.props(styles.value)}>
            <SkeletonText width={VALUE_WIDTHS[index % VALUE_WIDTHS.length] ?? '60%'} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
