import * as stylex from '@stylexjs/stylex';
import { ArrowUpRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { RouteLink } from './route-link.tsx';

const styles = stylex.create({
  card: {
    'display': 'flex',
    'alignItems': 'flex-start',
    'justifyContent': 'space-between',
    'gap': spacing.md,
    'minWidth': 0,
    'padding': spacing.md,
    'borderWidth': 1,
    'borderStyle': 'solid',
    'borderColor': colors.line,
    'borderRadius': radii.md,
    'backgroundColor': colors.surface,
    'color': colors.ink,
    'textDecorationLine': 'none',
    'fontFamily': typography.fontFamily,
    'WebkitFontSmoothing': 'antialiased',
    ':hover': { backgroundColor: { [conditions.hoverPointer]: colors.canvas } },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: 1,
    },
  },
  lead: { display: 'flex', alignItems: 'flex-start', gap: spacing.sm, minWidth: 0, flex: 1 },
  icon: { display: 'inline-flex', alignItems: 'center', flexShrink: 0, color: colors.muted },
  copy: { display: 'grid', gap: spacing.xs, minWidth: 0 },
  title: {
    color: colors.ink,
    fontSize: typography.bodySize,
    fontWeight: typography.mediumWeight,
    lineHeight: typography.bodyLineHeight,
    overflowWrap: 'anywhere',
  },
  description: {
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    overflowWrap: 'anywhere',
  },
  externalIcon: { flexShrink: 0, color: colors.muted },
});

export type LinkCardProps = {
  readonly title: string;
  readonly description?: string | undefined;
  readonly href: string;
  readonly icon?: ReactNode;
  readonly isExternal?: boolean | undefined;
  readonly onNavigate?: (() => void) | undefined;
};

/**
 * Interactive destination link card for external references and launchpads. Replaces ad-hoc `<Panel><SurfaceLink>`
 * wrappers without allowing arbitrary card bloat around data surfaces.
 */
export function LinkCard({ title, description, href, icon, isExternal = false, onNavigate }: LinkCardProps): ReactNode {
  return (
    <RouteLink
      href={href}
      {...(isExternal && { target: '_blank', rel: 'noreferrer' })}
      onClick={(event) => {
        const isUninterceptable = onNavigate === undefined || isExternal;
        const isNotPrimaryClick = event.defaultPrevented || event.button !== 0;

        if (isUninterceptable || isNotPrimaryClick) {
          return;
        }

        const hasCommandModifier = event.metaKey || event.ctrlKey;
        const hasAlternateModifier = event.shiftKey || event.altKey;

        if (hasCommandModifier || hasAlternateModifier) {
          return;
        }

        event.preventDefault();
        onNavigate();
      }}
      {...stylex.props(styles.card)}
    >
      <span {...stylex.props(styles.lead)}>
        {icon !== undefined && icon !== null && (
          <span aria-hidden {...stylex.props(styles.icon)}>
            {icon}
          </span>
        )}
        <span {...stylex.props(styles.copy)}>
          <span {...stylex.props(styles.title)}>{title}</span>
          {description !== undefined && <span {...stylex.props(styles.description)}>{description}</span>}
        </span>
      </span>
      {isExternal && <ArrowUpRight size={15} aria-hidden {...stylex.props(styles.externalIcon)} />}
    </RouteLink>
  );
}
