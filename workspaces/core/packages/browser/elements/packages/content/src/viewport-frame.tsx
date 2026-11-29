import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { viewerStyles } from './viewer-styles.ts';

export type ViewportAspectRatio = '16/9' | '16/10' | '4/3' | 'fill';
export type ViewportFrameState = 'pending' | 'ready' | 'failed';

export type ViewportFrameProps = {
  /** Frame aspect ratio, or `'fill'` to occupy the parent container's height. Defaults to `'16/9'`. */
  readonly aspectRatio?: ViewportAspectRatio;
  /** Leading header content, such as a title or status indicator. */
  readonly headerStart?: ReactNode;
  /** Trailing header content, such as view actions or controls. */
  readonly headerEnd?: ReactNode;
  /** Optional inline notice bar rendered below the header and above the stage. */
  readonly notice?: ReactNode;
  /** Readiness of the stage content. Defaults to `'ready'`. */
  readonly state?: ViewportFrameState;
  /** Centered overlay shown over the stage while `state` is `'pending'` or `'failed'`. */
  readonly placeholder?: ReactNode;
  /** Media, canvas, or embedded frame mounted inside the contained `inset: 0` stage slot. */
  readonly children: ReactNode;
  /** Accessible name applied to the stage region. */
  readonly label?: string;
};

const styles = stylex.create({
  root: { display: 'flex', flexDirection: 'column', overflow: 'hidden' },
  rootIntrinsic: {},
  rootFill: { width: '100%', height: '100%', minHeight: 0 },
  headerStart: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    flex: '1 1 20ch',
    minWidth: 0,
    color: colors.ink,
    overflowWrap: 'anywhere',
  },
  headerEnd: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: spacing.sm,
    marginInlineStart: 'auto',
    minWidth: 0,
  },
  notice: {
    minWidth: 0,
    paddingBlock: spacing.sm,
    paddingInline: spacing.md,
    borderBlockEndWidth: 1,
    borderBlockEndStyle: 'solid',
    borderBlockEndColor: colors.line,
    backgroundColor: colors.surface,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
    color: colors.muted,
    overflowWrap: 'anywhere',
  },
  stage: {
    position: 'relative',
    width: '100%',
    minWidth: 0,
    minHeight: 0,
    overflow: 'hidden',
    backgroundColor: colors.canvas,
  },
  ratio16x9: { aspectRatio: '16 / 9' },
  ratio16x10: { aspectRatio: '16 / 10' },
  ratio4x3: { aspectRatio: '4 / 3' },
  ratioFill: { flex: 1, height: '100%' },
  content: {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    minWidth: 0,
    minHeight: 0,
    overflow: 'hidden',
  },
  overlay: {
    position: 'absolute',
    inset: 0,
    display: 'grid',
    placeItems: 'center',
    padding: spacing.lg,
    boxSizing: 'border-box',
    backgroundColor: colors.canvas,
    color: colors.muted,
    overflow: 'auto',
  },
});

const rootAspectStyles = {
  '16/9': styles.rootIntrinsic,
  '16/10': styles.rootIntrinsic,
  '4/3': styles.rootIntrinsic,
  'fill': styles.rootFill,
} satisfies Record<ViewportAspectRatio, stylex.StyleXStyles>;

const stageAspectStyles = {
  '16/9': styles.ratio16x9,
  '16/10': styles.ratio16x10,
  '4/3': styles.ratio4x3,
  'fill': styles.ratioFill,
} satisfies Record<ViewportAspectRatio, stylex.StyleXStyles>;

function ViewportHeader({
  headerStart,
  headerEnd,
}: {
  readonly headerStart: ReactNode;
  readonly headerEnd: ReactNode;
}): ReactNode {
  const hasHeaderStart = headerStart !== undefined && headerStart !== null;
  const hasHeaderEnd = headerEnd !== undefined && headerEnd !== null;

  return (
    <div {...stylex.props(viewerStyles.header)}>
      {hasHeaderStart && <div {...stylex.props(styles.headerStart)}>{headerStart}</div>}
      {hasHeaderEnd && <div {...stylex.props(styles.headerEnd)}>{headerEnd}</div>}
    </div>
  );
}

/**
 * Framed container for canvas, iframe, or custom media stages with an optional header bar, inline notice strip, and
 * pending or failed overlay. Isolates stage geometry inside an `inset: 0` wrapper so embedded content cannot expand
 * surrounding CSS Grid or flex tracks.
 */
export function ViewportFrame({
  aspectRatio = '16/9',
  headerStart,
  headerEnd,
  notice,
  state = 'ready',
  placeholder,
  children,
  label,
}: ViewportFrameProps): ReactNode {
  const hasHeaderStart = headerStart !== undefined && headerStart !== null;
  const hasHeaderEnd = headerEnd !== undefined && headerEnd !== null;
  const hasHeader = hasHeaderStart || hasHeaderEnd;
  const hasNotice = notice !== undefined && notice !== null;
  const hasPlaceholder = placeholder !== undefined && placeholder !== null;
  const isOverlayVisible = state !== 'ready' && hasPlaceholder;

  return (
    <div {...stylex.props(viewerStyles.root, styles.root, rootAspectStyles[aspectRatio])}>
      {hasHeader && <ViewportHeader headerStart={headerStart} headerEnd={headerEnd} />}
      {hasNotice && <div {...stylex.props(styles.notice)}>{notice}</div>}
      <div
        role={label === undefined ? undefined : 'region'}
        aria-label={label}
        aria-busy={state === 'pending' || undefined}
        data-state={state}
        {...stylex.props(styles.stage, stageAspectStyles[aspectRatio])}
      >
        <div aria-hidden={isOverlayVisible || undefined} inert={isOverlayVisible} {...stylex.props(styles.content)}>
          {children}
        </div>
        {isOverlayVisible && <div {...stylex.props(styles.overlay)}>{placeholder}</div>}
      </div>
    </div>
  );
}
