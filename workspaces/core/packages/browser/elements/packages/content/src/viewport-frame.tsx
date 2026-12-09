import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import type { PlacementStyle } from '../../foundations/src/style-composition.ts';
import { colors, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { hasRenderableNode } from './has-renderable-node.ts';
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
  readonly xstyle?: PlacementStyle;
};

const styles = stylex.create({
  root: { display: 'flex', flexDirection: 'column', boxSizing: 'border-box', width: '100%', overflow: 'hidden' },
  rootIntrinsic: {},
  rootFill: { height: '100%', minHeight: 0 },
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
  ratioFill: { flex: 1, minHeight: 0 },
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
  const hasHeaderStart = hasRenderableNode(headerStart);
  const hasHeaderEnd = hasRenderableNode(headerEnd);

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
  xstyle,
}: ViewportFrameProps): ReactNode {
  const overlayScroll = useScrollTabIndex<HTMLDivElement>();
  const hasHeaderStart = hasRenderableNode(headerStart);
  const hasHeaderEnd = hasRenderableNode(headerEnd);
  const hasHeader = hasHeaderStart || hasHeaderEnd;
  const hasNotice = hasRenderableNode(notice);
  const hasPlaceholder = hasRenderableNode(placeholder);
  const isOverlayVisible = state !== 'ready' && hasPlaceholder;
  const trimmedLabel = label?.trim();
  const hasAccessibleLabel = trimmedLabel !== undefined && trimmedLabel.length > 0;

  const overlayLabel = hasAccessibleLabel ? trimmedLabel : state === 'failed' ? 'Viewport error' : 'Viewport status';

  return (
    <div {...stylex.props(viewerStyles.root, styles.root, rootAspectStyles[aspectRatio], xstyle)}>
      {hasHeader && <ViewportHeader headerStart={headerStart} headerEnd={headerEnd} />}
      {hasNotice && <div {...stylex.props(styles.notice)}>{notice}</div>}
      <div
        role={!isOverlayVisible && hasAccessibleLabel ? 'region' : undefined}
        aria-label={!isOverlayVisible && hasAccessibleLabel ? trimmedLabel : undefined}
        aria-busy={state === 'pending' || undefined}
        data-state={state}
        {...stylex.props(styles.stage, stageAspectStyles[aspectRatio])}
      >
        <div
          data-mechane-viewport-stage=""
          aria-hidden={isOverlayVisible || undefined}
          inert={isOverlayVisible}
          {...stylex.props(styles.content)}
        >
          {children}
        </div>
        {isOverlayVisible && (
          <div
            ref={overlayScroll.ref}
            role="region"
            aria-label={overlayLabel}
            tabIndex={overlayScroll.tabIndex}
            {...stylex.props(viewerStyles.scrollRegion, styles.overlay)}
          >
            {placeholder}
          </div>
        )}
      </div>
    </div>
  );
}
