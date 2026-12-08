import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { colors, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

export type ActionCalloutTone = 'neutral' | 'warning' | 'negative';

const styles = stylex.create({
  root: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    minWidth: 0,
    paddingBlock: spacing.md,
    paddingInline: spacing.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderRadius: radii.md,
    fontFamily: typography.fontFamily,
    WebkitFontSmoothing: 'antialiased',
  },
  neutral: { borderColor: colors.line, backgroundColor: colors.canvas },
  warning: { borderColor: colors.warning, backgroundColor: colors.surface },
  negative: { borderColor: colors.danger, backgroundColor: colors.surface },
  copy: { display: 'grid', gap: spacing.xs, minWidth: 0, flex: '1 1 240px' },
  title: {
    margin: 0,
    color: colors.ink,
    fontSize: typography.bodySize,
    fontWeight: typography.strongWeight,
    lineHeight: typography.bodyLineHeight,
  },
  description: {
    margin: 0,
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  action: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm, flexShrink: 0 },
});

const toneStyles = { neutral: styles.neutral, warning: styles.warning, negative: styles.negative } satisfies Record<
  ActionCalloutTone,
  stylex.StyleXStyles
>;

export type ActionCalloutProps = {
  readonly title: string;
  readonly description?: ReactNode;
  readonly tone?: ActionCalloutTone | undefined;
  readonly action?: ReactNode;
};

/**
 * Single-purpose inline attention/decision strip for approvals, warnings, or required next steps. Replaces generic
 * bordered `Panel` callouts.
 */
export function ActionCallout({ title, description, tone = 'neutral', action }: ActionCalloutProps): ReactNode {
  return (
    <div
      role={tone === 'negative' ? 'alert' : 'region'}
      aria-label={title}
      {...stylex.props(styles.root, toneStyles[tone])}
    >
      <div {...stylex.props(styles.copy)}>
        <p {...stylex.props(styles.title)}>{title}</p>
        {description !== undefined && description !== null && (
          <div {...stylex.props(styles.description)}>{description}</div>
        )}
      </div>
      {action !== undefined && action !== null && <div {...stylex.props(styles.action)}>{action}</div>}
    </div>
  );
}
