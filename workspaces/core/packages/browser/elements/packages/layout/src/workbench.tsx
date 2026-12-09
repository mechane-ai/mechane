import * as stylex from '@stylexjs/stylex';
import { ArrowLeft } from 'lucide-react';
import { useId } from 'react';
import type { ReactNode } from 'react';
import { RouteLink } from '../../core/src/index.ts';
import type { FreshnessState } from '../../feedback/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { useScrollTabIndex } from '../../foundations/src/use-scroll-tab-index.ts';
import { isCurrentPageClick } from '../../navigation/src/index.ts';
import { frameConditions } from './frame.stylex.ts';
import { PageTitle } from './page-context.tsx';
import { PageLayout } from './page-layout.tsx';
import { Resizable } from './resizable.tsx';
import { renderPageActions, wrapSurface } from './workspace-page.tsx';
import type { ExclusivePageActions, SurfaceBleed } from './workspace-page.tsx';

const styles = stylex.create({
  root: {
    display: 'flex',
    flexDirection: 'column',
    height: '100dvh',
    maxHeight: '100%',
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    containerType: 'inline-size',
    containerName: 'workbench',
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    fontWeight: typography.regularWeight,
    WebkitFontSmoothing: 'antialiased',
  },
  banner: { flexShrink: 0, minWidth: 0 },
  header: {
    minWidth: 0,
    flexShrink: 0,
    paddingBlock: spacing.lg,
    paddingInline: spacing.xl,
    borderBottomWidth: 1,
    borderBottomStyle: 'solid',
    borderBottomColor: colors.line,
  },
  body: { display: 'flex', flex: 1, minWidth: 0, minHeight: 0, overflow: 'clip' },
  scroll: {
    'overflowY': 'auto',
    'overscrollBehaviorY': 'contain',
    'flex': 1,
    'minWidth': 0,
    'minHeight': 0,
    'outlineStyle': 'none',
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  footer: {
    flexShrink: 0,
    padding: spacing.lg,
    borderTopWidth: 1,
    borderTopStyle: 'solid',
    borderTopColor: colors.line,
    backgroundColor: colors.surface,
  },
  split: { position: 'relative' },
  pane: { display: 'flex', flexDirection: 'column' },
  fullPane: { position: 'absolute', inset: 0 },
  compactInspector: { position: { default: 'relative', [frameConditions.workbenchCompact]: 'absolute' }, inset: 0 },
  desktopOnly: { display: { default: 'flex', [frameConditions.workbenchCompact]: 'none' } },
  inspector: { minHeight: 0, minWidth: 0, flex: 1, overflow: 'auto', backgroundColor: colors.surface },
  breadcrumb: { display: 'inline-flex', alignItems: 'center', gap: spacing.xs, minWidth: 0, maxWidth: '100%' },
  breadcrumbSeparator: { color: colors.faint, flexShrink: 0, userSelect: 'none' },
  breadcrumbCurrent: {
    margin: 0,
    fontSize: 'inherit',
    fontWeight: typography.mediumWeight,
    color: colors.ink,
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    outlineStyle: 'none',
  },
  back: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': spacing.sm,
    'minHeight': controls.coarseTarget,
    'minWidth': 0,
    'maxWidth': '100%',
    'flexShrink': 0,
    'color': colors.muted,
    'textDecorationLine': 'none',
    ':hover': {
      color: { [conditions.hoverPointer]: colors.ink },
      textDecorationLine: { [conditions.hoverPointer]: 'underline' },
    },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  backIcon: { flexShrink: 0 },
  backLabel: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
});

export type WorkbenchBack = {
  readonly label: string;
  readonly href: string;
  readonly onBack?: (() => void) | undefined;
};

export type WorkbenchProps = {
  readonly header?: ReactNode;
  readonly children: ReactNode;
  readonly inspector?: { readonly label: string; readonly content: ReactNode } | undefined;
};

export function Workbench({ header, children, inspector }: WorkbenchProps): ReactNode {
  const id = useId();
  const hasInspector = inspector !== undefined;

  return (
    <div {...stylex.props(styles.root)}>
      {header !== undefined && header !== null && <div {...stylex.props(styles.header)}>{header}</div>}
      <div {...stylex.props(styles.body)}>
        <Resizable.Root disabled={!hasInspector} {...stylex.props(styles.split)}>
          <Resizable.Pane
            id={`${id}-main`}
            initialSizePercent={64}
            minimumSizePercent={30}
            {...stylex.props(styles.pane, hasInspector ? styles.desktopOnly : styles.fullPane)}
          >
            {children}
          </Resizable.Pane>
          {inspector !== undefined && (
            <>
              <Resizable.Handle aria-label={`Resize ${inspector.label}`} {...stylex.props(styles.desktopOnly)} />
              <Resizable.Pane
                id={`${id}-inspector`}
                initialSizePercent={36}
                minimumSizePercent={20}
                maximumSizePercent={70}
                {...stylex.props(styles.pane, styles.compactInspector)}
              >
                <aside aria-label={inspector.label} {...stylex.props(styles.inspector)}>
                  {inspector.content}
                </aside>
              </Resizable.Pane>
            </>
          )}
        </Resizable.Root>
      </div>
    </div>
  );
}

export type WorkbenchPageProps<Label extends string = string> = WorkbenchProps & {
  readonly title: ReactNode;
  readonly back?: WorkbenchBack | undefined;
  readonly banner?: ReactNode;
  readonly status?: ReactNode;
  readonly freshness?: FreshnessState | undefined;
  readonly scrollRestorationId?: string | undefined;
} & ExclusivePageActions<Label>;

/**
 * Full-height page shell wrapping `Workbench` with standard top toolbar chrome (`title`, optional `back / title`
 * breadcrumb, optional `banner`, `status`, `freshness`, and bounded typed `actions`).
 */
export function WorkbenchPage<Label extends string = string>({
  title,
  back,
  banner,
  status,
  freshness,
  action,
  actions,
  scrollRestorationId,
  header,
  inspector,
  children,
}: WorkbenchPageProps<Label>): ReactNode {
  const headerActions = renderPageActions({ action, actions, status, freshness });
  const hasTitle = title !== undefined && title !== null;

  const toolbarTitle =
    back === undefined ? (
      title
    ) : (
      <span {...stylex.props(styles.breadcrumb)}>
        <RouteLink
          href={back.href}
          {...stylex.props(styles.back)}
          onClick={(event) => {
            if (back.onBack === undefined || event.defaultPrevented || !isCurrentPageClick(event)) {
              return;
            }

            event.preventDefault();
            back.onBack();
          }}
        >
          <ArrowLeft size={14} aria-hidden {...stylex.props(styles.backIcon)} />
          <span {...stylex.props(styles.backLabel)}>{back.label}</span>
        </RouteLink>
        {hasTitle && (
          <>
            <span aria-hidden {...stylex.props(styles.breadcrumbSeparator)}>
              /
            </span>
            <PageTitle tabIndex={-1} aria-current="page" {...stylex.props(styles.breadcrumbCurrent)}>
              {title}
            </PageTitle>
          </>
        )}
      </span>
    );

  return (
    <PageLayout
      title={toolbarTitle}
      showBreadcrumb={back !== undefined}
      actions={headerActions}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <div data-mechane-page="workbench" {...stylex.props(styles.root)}>
        {banner !== undefined && banner !== null && <div {...stylex.props(styles.banner)}>{banner}</div>}
        <Workbench header={header} inspector={inspector}>
          {children}
        </Workbench>
      </div>
    </PageLayout>
  );
}

export function WorkbenchScroll({
  label,
  bleed = 'full',
  children,
  scrollRestorationId,
}: {
  readonly label: string;
  readonly bleed?: SurfaceBleed | undefined;
  readonly children: ReactNode;
  readonly scrollRestorationId?: string;
}): ReactNode {
  const scroll = useScrollTabIndex<HTMLDivElement>();

  return (
    <div
      ref={scroll.ref}
      role="region"
      aria-label={label}
      tabIndex={scroll.tabIndex}
      data-scroll-restoration-id={scrollRestorationId}
      {...stylex.props(styles.scroll)}
    >
      {wrapSurface(children, bleed)}
    </div>
  );
}

export function WorkbenchFooter({ children }: { readonly children: ReactNode }): ReactNode {
  return <div {...stylex.props(styles.footer)}>{children}</div>;
}
