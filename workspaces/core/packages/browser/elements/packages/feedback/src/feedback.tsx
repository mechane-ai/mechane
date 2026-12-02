import * as stylex from '@stylexjs/stylex';
import { mergeProps } from '@ui-sdk/react/primitive';
import { Box } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { Muted, Subheading } from '../../core/src/index.ts';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';

const styles = stylex.create({
  empty: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    minWidth: 0,
    maxWidth: '100%',
    boxSizing: 'border-box',
    paddingBlock: spacing.xxl,
    paddingInline: spacing.xl,
    gap: spacing.md,
    fontFamily: typography.fontFamily,
    fontWeight: typography.regularWeight,
    WebkitFontSmoothing: 'antialiased',
    overflowWrap: 'anywhere',
  },
  emptyIcon: { color: colors.muted, flexShrink: 0 },
  emptyAction: {
    display: 'flex',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: spacing.sm,
    minWidth: 0,
    maxWidth: '100%',
  },
});

type EmptyStateProps = Omit<ComponentProps<'div'>, 'title'> & { readonly title: string; readonly action?: ReactNode };

export function EmptyState({ title, children, action, ...props }: EmptyStateProps): ReactNode {
  return (
    <div {...mergeProps(stylex.props(styles.empty), props)}>
      <Box size={22} aria-hidden {...stylex.props(styles.emptyIcon)} />
      <Subheading>{title}</Subheading>
      {children !== undefined && children !== null && <Muted>{children}</Muted>}
      {action !== undefined && action !== null && <div {...stylex.props(styles.emptyAction)}>{action}</div>}
    </div>
  );
}
