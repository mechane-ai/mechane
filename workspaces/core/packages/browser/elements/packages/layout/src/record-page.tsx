import * as stylex from '@stylexjs/stylex';
import { ArrowLeft } from 'lucide-react';
import { Children, useId, useState } from 'react';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Heading, Muted, RouteLink } from '../../core/src/index.ts';
import { ReadView } from '../../feedback/src/index.ts';
import type { FreshnessState, ReadState } from '../../feedback/src/index.ts';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, pageGeometry, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { isCurrentPageClick } from '../../navigation/src/index.ts';
import type { PageNavigationItem } from '../../navigation/src/index.ts';
import { frame } from './frame.stylex.ts';
import { PageTitle } from './page-context.tsx';
import { PageInset } from './page-inset.tsx';
import { PageLayout } from './page-layout.tsx';
import { ReadingColumn } from './reading-column.tsx';
import { renderPageActions, wrapSurface } from './workspace-page.tsx';
import type { ExclusivePageActions, SurfaceBleed, WorkspaceRouteTab } from './workspace-page.tsx';

const styles = stylex.create({
  pageBody: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
  tabPanel: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0, paddingTop: 0 },
  body: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'flex-start',
    gap: pageGeometry.sectionGap,
    minWidth: 0,
    color: colors.ink,
    fontFamily: typography.fontFamily,
    fontSize: typography.bodySize,
    lineHeight: typography.bodyLineHeight,
    WebkitFontSmoothing: 'antialiased',
  },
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
  toolbarIcon: { display: 'inline-flex', alignItems: 'center', flexShrink: 0, color: colors.muted },
  back: {
    'display': 'inline-flex',
    'alignItems': 'center',
    'gap': spacing.sm,
    'minHeight': controls.coarseTarget,
    'minWidth': 0,
    'maxWidth': '100%',
    'color': colors.ink,
    'textDecorationLine': 'none',
    ':hover': { textDecorationLine: { [conditions.hoverPointer]: 'underline' } },
    ':focus-visible': {
      outlineWidth: controls.focusWidth,
      outlineStyle: 'solid',
      outlineColor: colors.focus,
      outlineOffset: -2,
    },
  },
  breadcrumbBack: {
    'color': colors.muted,
    'flexShrink': 0,
    ':hover': {
      color: { [conditions.hoverPointer]: colors.ink },
      textDecorationLine: { [conditions.hoverPointer]: 'underline' },
    },
  },
  backIcon: { flexShrink: 0 },
  backLabel: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  content: {
    display: 'flex',
    flexDirection: 'column',
    flexBasis: frame.recordContentWidth,
    flexGrow: 1,
    gap: pageGeometry.sectionGap,
    minWidth: 0,
  },
  singleStack: { display: 'flex', flexDirection: 'column', gap: pageGeometry.sectionGap, minWidth: 0 },
  header: { display: 'grid', gap: spacing.md, minWidth: 0 },
  identity: { display: 'flex', alignItems: 'center', gap: spacing.md, minWidth: 0 },
  meta: {
    display: 'flex',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.md,
    rowGap: spacing.xs,
    minWidth: 0,
    color: colors.muted,
    fontSize: typography.captionSize,
    lineHeight: typography.captionLineHeight,
  },
  title: { minWidth: 0, outlineStyle: 'none' },
  skeletonLine: { display: 'inline-flex', alignItems: 'center', height: '1lh', maxWidth: '100%', verticalAlign: 'top' },
  skeletonBar: {
    display: 'block',
    width: '100%',
    height: '0.6em',
    backgroundColor: colors.line,
    borderRadius: radii.sm,
  },
  titleSkeleton: { width: '18ch' },
  descriptionSkeleton: { width: '36ch' },
  icon: { display: 'inline-flex', alignItems: 'center', flexShrink: 0 },
  aside: {
    display: 'flex',
    flexDirection: 'column',
    flexBasis: frame.recordAsideWidth,
    flexGrow: 1,
    gap: spacing.xl,
    minWidth: 0,
  },
});

export type RecordPageBodyProps = { readonly children: ReactNode };
export type RecordPageInsetProps = { readonly children: ReactNode };

type RecordBackProps = {
  readonly backLabel: string;
  readonly backHref: string;
  readonly onBack?: () => void;
  readonly actions?: ReactNode;
};

export type RecordPageHeaderProps = {
  readonly title?: ReactNode;
  readonly description?: ReactNode;
  /** Inline metadata row inside `<header>` for `Status`, `Badge`, `CopyValue` ID, or `Timestamp`. */
  readonly meta?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement>;
  /** Use the compact operational heading scale instead of the hero page title. */
  readonly isCompact?: boolean | undefined;
  /** Reserve the heading (and optional description) height with skeletons on a cold load for zero CLS. */
  readonly isLoading?: boolean | undefined;
  /** Reserve the description line height while `isLoading` is true even before description text is known. */
  readonly hasDescription?: boolean | undefined;
};

export type RecordPageAsideProps = { readonly children: ReactNode; readonly label?: string };

function RecordBackLink({
  backLabel,
  backHref,
  onBack,
  isBreadcrumb = false,
}: RecordBackProps & { readonly isBreadcrumb?: boolean }): ReactNode {
  return (
    <RouteLink
      href={backHref}
      {...stylex.props(styles.back, isBreadcrumb && styles.breadcrumbBack)}
      onClick={(event) => {
        if (onBack === undefined || event.defaultPrevented || !isCurrentPageClick(event)) {
          return;
        }

        event.preventDefault();
        onBack();
      }}
    >
      <ArrowLeft size={isBreadcrumb ? 14 : 16} aria-hidden {...stylex.props(styles.backIcon)} />
      <span {...stylex.props(styles.backLabel)}>{backLabel}</span>
    </RouteLink>
  );
}

function RecordBreadcrumb({
  backLabel,
  backHref,
  onBack,
  title,
  icon,
  titleRef,
  isTitleLoading = false,
}: Omit<RecordBackProps, 'actions'> & {
  readonly title?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  readonly isTitleLoading?: boolean | undefined;
}): ReactNode {
  const hasTitle = isTitleLoading || (title !== undefined && title !== null);
  const showIcon = !isTitleLoading && Boolean(icon);

  const iconNode = showIcon ? (
    <span aria-hidden {...stylex.props(styles.toolbarIcon)}>
      {icon}
    </span>
  ) : null;

  return (
    <span {...stylex.props(styles.breadcrumb)}>
      <RecordBackLink
        backLabel={backLabel}
        backHref={backHref}
        {...(onBack !== undefined && { onBack })}
        isBreadcrumb={hasTitle}
      />
      {hasTitle && (
        <>
          <span aria-hidden {...stylex.props(styles.breadcrumbSeparator)}>
            /
          </span>
          {iconNode}
          {isTitleLoading ? (
            <span {...stylex.props(styles.breadcrumbCurrent)}>
              <SkeletonText width="16ch" />
            </span>
          ) : (
            <PageTitle
              {...(titleRef !== undefined && { ref: titleRef })}
              tabIndex={-1}
              aria-current="page"
              {...stylex.props(styles.breadcrumbCurrent)}
            >
              {title}
            </PageTitle>
          )}
        </>
      )}
    </span>
  );
}

function RecordLayout<Item extends string = string>({
  title,
  icon,
  titleRef,
  isTitleLoading,
  navigation,
  tabs,
  hasTabActionsSlot,
  scrollRestorationId,
  children,
  ...props
}: RecordBackProps & {
  readonly title?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  readonly isTitleLoading?: boolean | undefined;
  readonly navigation?: ComponentProps<typeof PageLayout<Item>>['navigation'];
  readonly tabs?: ComponentProps<typeof PageLayout<Item>>['tabs'];
  readonly hasTabActionsSlot?: boolean | undefined;
  readonly scrollRestorationId?: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const hasBreadcrumbTitle = isTitleLoading === true || (title !== undefined && title !== null);

  return (
    <PageLayout
      showBreadcrumb
      actions={props.actions}
      title={
        hasBreadcrumbTitle ? (
          <RecordBreadcrumb
            backLabel={props.backLabel}
            backHref={props.backHref}
            {...(props.onBack !== undefined && { onBack: props.onBack })}
            title={title}
            icon={icon}
            titleRef={titleRef}
            isTitleLoading={isTitleLoading}
          />
        ) : (
          <RecordBackLink {...props} />
        )
      }
      navigation={navigation}
      tabs={tabs}
      {...(hasTabActionsSlot !== undefined && { hasTabActionsSlot })}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <div data-mechane-page="record" {...stylex.props(styles.pageBody)}>
        {children}
      </div>
    </PageLayout>
  );
}

function RecordPageBody({ children }: RecordPageBodyProps): ReactNode {
  return (
    <PageInset>
      <div {...stylex.props(styles.body)}>{children}</div>
    </PageInset>
  );
}

function RecordPageInset({ children }: RecordPageInsetProps): ReactNode {
  return <div {...stylex.props(styles.content)}>{children}</div>;
}

function RecordPageHeader({
  title,
  description,
  meta,
  icon,
  titleRef,
  isCompact = false,
  isLoading = false,
  hasDescription = false,
}: RecordPageHeaderProps): ReactNode {
  const hasMeta = Children.toArray(meta).length > 0;

  const shouldShowDescription = isLoading
    ? hasDescription || (description !== undefined && description !== null)
    : description !== undefined && description !== null;

  return (
    <header {...stylex.props(styles.header)}>
      <div {...stylex.props(styles.identity)}>
        {icon !== undefined && icon !== null && (
          <span aria-hidden {...stylex.props(styles.icon)}>
            {icon}
          </span>
        )}
        {isLoading ? (
          <Heading isCompact={isCompact} aria-hidden {...stylex.props(styles.title)}>
            <span {...stylex.props(styles.skeletonLine, styles.titleSkeleton)}>
              <span {...stylex.props(styles.skeletonBar)} />
            </span>
          </Heading>
        ) : (
          <PageTitle
            render={<Heading isCompact={isCompact} />}
            ref={titleRef}
            tabIndex={-1}
            {...stylex.props(styles.title)}
          >
            {title}
          </PageTitle>
        )}
      </div>
      {hasMeta && <div {...stylex.props(styles.meta)}>{meta}</div>}
      {shouldShowDescription && (
        <Muted aria-hidden={isLoading ? true : undefined}>
          {isLoading ? (
            <span {...stylex.props(styles.skeletonLine, styles.descriptionSkeleton)}>
              <span {...stylex.props(styles.skeletonBar)} />
            </span>
          ) : (
            description
          )}
        </Muted>
      )}
    </header>
  );
}

function RecordPageAside({ children, label = 'Properties' }: RecordPageAsideProps): ReactNode {
  return (
    <aside aria-label={label} {...stylex.props(styles.aside)}>
      {children}
    </aside>
  );
}

export type RecordPageViewAside = { readonly label?: string | undefined; readonly content: ReactNode };

/** One tab inside `RecordPage.View` (`body.kind === 'tabs'`). */
export type RecordPageTab<TabId extends string = string> = {
  readonly id: TabId;
  readonly label: string;
  readonly content: ReactNode;
  readonly bleed?: SurfaceBleed | undefined;
  readonly aside?: RecordPageViewAside | undefined;
};

export type RecordPageViewBody<TabId extends string = string> =
  | { readonly kind: 'single'; readonly content: ReactNode; readonly bleed?: SurfaceBleed | undefined }
  | {
      readonly kind: 'tabs';
      readonly label: string;
      readonly items: readonly [RecordPageTab<TabId>, RecordPageTab<TabId>, ...ReadonlyArray<RecordPageTab<TabId>>];
      readonly selectedId?: TabId | undefined;
      readonly defaultSelectedId?: TabId | undefined;
      readonly onSelectTab?: ((tabId: TabId) => void) | undefined;
    }
  | {
      readonly kind: 'route-tabs';
      readonly label: string;
      readonly tabs: readonly [
        WorkspaceRouteTab<TabId>,
        WorkspaceRouteTab<TabId>,
        ...ReadonlyArray<WorkspaceRouteTab<TabId>>,
      ];
      readonly selectedId: TabId;
      readonly onNavigate?: ((tabId: TabId) => void) | undefined;
      readonly outlet: ReactNode;
      readonly bleed?: SurfaceBleed | undefined;
    };

type RecordPageViewBase<Label extends string = string> = {
  readonly title: ReactNode;
  /** Compact inline metadata (e.g. `Status`, `Badge`, `CopyValue`, `Timestamp`) rendered in the top toolbar. */
  readonly meta?: ReactNode;
  readonly icon?: ReactNode;
  readonly titleRef?: Ref<HTMLHeadingElement> | undefined;
  readonly status?: ReactNode;
  readonly freshness?: FreshnessState | undefined;
} & ExclusivePageActions<Label>;

type RecordPageViewSingleBody = Extract<RecordPageViewBody<never>, { readonly kind: 'single' }>;
type RecordPageViewTabbedBody<TabId extends string> = Exclude<RecordPageViewBody<TabId>, { readonly kind: 'single' }>;

export type RecordPageViewLoaded<
  TabId extends string = string,
  Label extends string = string,
> = RecordPageViewBase<Label> &
  (
    | {
        readonly body: RecordPageViewSingleBody;
        readonly description?: ReactNode;
        readonly metrics?: ReactNode;
        /** Optional primary media or replay surface displayed above single-view record content. */
        readonly hero?: ReactNode;
        readonly aside?: RecordPageViewAside | undefined;
      }
    | {
        readonly body: RecordPageViewTabbedBody<TabId>;
        readonly aside?: RecordPageViewAside | undefined;
        readonly description?: never;
        readonly metrics?: never;
        readonly hero?: never;
      }
  );

export type RecordPageViewProps<Data = never, TabId extends string = string, Label extends string = string> = Omit<
  RecordBackProps,
  'actions'
> & { readonly scrollRestorationId?: string | undefined } & (
    | (RecordPageViewLoaded<TabId, Label> & { readonly read?: never })
    | {
        readonly read: ReadState<Data>;
        readonly label?: string | undefined;
        readonly placeholder: ReactNode;
        readonly errorTitle?: string | undefined;
        readonly retryLabel?: string | undefined;
        readonly render: (data: Data) => RecordPageViewLoaded<TabId, Label>;
      }
  );

function renderTabbedSurface(
  content: ReactNode,
  bleed: SurfaceBleed,
  aside: RecordPageViewAside | undefined,
): ReactNode {
  if (bleed === 'inset' && aside !== undefined) {
    return (
      <div data-mechane-block="surface" data-mechane-bleed="inset" {...stylex.props(styles.pageBody)}>
        <RecordPageBody>
          <RecordPageInset>{content}</RecordPageInset>
          <RecordPageAside {...(aside.label !== undefined && { label: aside.label })}>{aside.content}</RecordPageAside>
        </RecordPageBody>
      </div>
    );
  }

  return (
    <div data-mechane-block="surface" data-mechane-bleed={bleed} {...stylex.props(styles.pageBody)}>
      {wrapSurface(content, bleed)}
    </div>
  );
}

function renderSingleBody(
  loaded: {
    readonly body: RecordPageViewSingleBody;
    readonly description?: ReactNode;
    readonly metrics?: ReactNode;
    readonly hero?: ReactNode;
    readonly aside?: RecordPageViewAside | undefined;
  },
  wrapRead: (node: ReactNode) => ReactNode,
): ReactNode {
  const bleed = loaded.body.bleed ?? 'inset';
  const hasDescription = loaded.description !== undefined && loaded.description !== null;
  const hasMetrics = loaded.metrics !== undefined && loaded.metrics !== null;
  const hasHero = loaded.hero !== undefined && loaded.hero !== null;

  if (bleed === 'full') {
    const hasHeader = hasDescription || hasMetrics;
    const hasTopInset = hasHeader || hasHero;

    const descriptionNode = hasDescription ? <Muted>{loaded.description}</Muted> : null;

    const metricsNode = hasMetrics ? (
      <div data-mechane-block="summary" data-mechane-bleed="inset">
        {loaded.metrics}
      </div>
    ) : null;

    const heroNode = hasHero ? loaded.hero : null;

    const topInsetNode = hasTopInset ? (
      <PageInset>
        <div {...stylex.props(styles.singleStack)}>
          {descriptionNode}
          {metricsNode}
          {heroNode}
        </div>
      </PageInset>
    ) : null;

    return (
      <div {...stylex.props(styles.pageBody)}>
        {topInsetNode}
        <div data-mechane-block="surface" data-mechane-bleed="full" {...stylex.props(styles.pageBody)}>
          {wrapRead(loaded.body.content)}
        </div>
      </div>
    );
  }

  if (bleed === 'reading') {
    return (
      <div data-mechane-block="surface" data-mechane-bleed="reading" {...stylex.props(styles.pageBody)}>
        <ReadingColumn>
          <div {...stylex.props(styles.singleStack)}>
            {hasDescription && <Muted>{loaded.description}</Muted>}
            {hasMetrics && (
              <div data-mechane-block="summary" data-mechane-bleed="reading">
                {loaded.metrics}
              </div>
            )}
            {wrapRead(
              <>
                {loaded.hero}
                {loaded.body.content}
              </>,
            )}
          </div>
        </ReadingColumn>
      </div>
    );
  }

  return (
    <RecordPageBody>
      <RecordPageInset>
        {hasDescription && <Muted>{loaded.description}</Muted>}
        {hasMetrics && (
          <div data-mechane-block="summary" data-mechane-bleed="inset">
            {loaded.metrics}
          </div>
        )}
        <div data-mechane-block="surface" data-mechane-bleed="inset">
          {wrapRead(
            <>
              {loaded.hero}
              {loaded.body.content}
            </>,
          )}
        </div>
      </RecordPageInset>
      {loaded.aside !== undefined && (
        <RecordPageAside {...(loaded.aside.label !== undefined && { label: loaded.aside.label })}>
          {loaded.aside.content}
        </RecordPageAside>
      )}
    </RecordPageBody>
  );
}

/**
 * Primary record detail view with unified top breadcrumb toolbar (`backLabel / title`, `meta`, `status`, `freshness`,
 * bounded typed actions), full-width sticky header tabs (`tabs` / `route-tabs`), per-tab bleed modes, and built-in
 * async `read` handling.
 */
function RecordPageView<Data = never, TabId extends string = string, Label extends string = string>(
  props: RecordPageViewProps<Data, TabId, Label>,
): ReactNode {
  const { backLabel, backHref, onBack, scrollRestorationId } = props;
  const tabsId = useId();

  const initialTabId =
    props.read === undefined && props.body.kind === 'tabs'
      ? (props.body.defaultSelectedId ?? props.body.items[0].id)
      : undefined;

  const [localTabId, setLocalTabId] = useState<TabId | undefined>(initialTabId);

  function resolveLoadedRecord(): RecordPageViewLoaded<TabId, Label> | undefined {
    if (props.read === undefined) {
      return props;
    }

    if (props.read.data === undefined) {
      return undefined;
    }

    return props.render(props.read.data);
  }

  const loaded = resolveLoadedRecord();

  if (loaded === undefined && props.read !== undefined) {
    const isColdPending = props.read.status === 'pending';

    return (
      <RecordLayout
        backLabel={backLabel}
        backHref={backHref}
        {...(onBack !== undefined && { onBack })}
        isTitleLoading={isColdPending}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
      >
        <RecordPageBody>
          <RecordPageInset>
            <ReadView
              label={props.label ?? `Loading ${backLabel}`}
              read={props.read}
              placeholder={props.placeholder}
              {...(props.errorTitle !== undefined && { errorTitle: props.errorTitle })}
              {...(props.retryLabel !== undefined && { retryLabel: props.retryLabel })}
              render={() => null}
            />
          </RecordPageInset>
        </RecordPageBody>
      </RecordLayout>
    );
  }

  if (loaded === undefined) {
    return null;
  }

  const headerActions = renderPageActions({
    action: loaded.action,
    actions: loaded.actions,
    status: loaded.status,
    meta: loaded.meta,
    freshness: loaded.freshness,
  });

  function wrapRead(node: ReactNode): ReactNode {
    if (props.read === undefined) {
      return node;
    }

    return (
      <ReadView
        label={props.label ?? `Loading ${backLabel}`}
        read={props.read}
        placeholder={props.placeholder}
        {...(props.errorTitle !== undefined && { errorTitle: props.errorTitle })}
        {...(props.retryLabel !== undefined && { retryLabel: props.retryLabel })}
        render={() => node}
      />
    );
  }

  if (loaded.body.kind === 'route-tabs') {
    const routeBody = loaded.body;
    const tabBleed = routeBody.bleed ?? 'inset';

    const navigation = {
      label: routeBody.label,
      items: routeBody.tabs.map((tab): PageNavigationItem<TabId> => ({ id: tab.id, label: tab.label, href: tab.href })),
      selectedId: routeBody.selectedId,
      onNavigate: (item: PageNavigationItem<TabId>) => {
        routeBody.onNavigate?.(item.id);
      },
    };

    return (
      <RecordLayout
        backLabel={backLabel}
        backHref={backHref}
        {...(onBack !== undefined && { onBack })}
        title={loaded.title}
        icon={loaded.icon}
        titleRef={loaded.titleRef}
        actions={headerActions}
        navigation={navigation}
        hasTabActionsSlot={tabBleed === 'full'}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
      >
        {renderTabbedSurface(wrapRead(routeBody.outlet), tabBleed, loaded.aside)}
      </RecordLayout>
    );
  }

  if (loaded.body.kind === 'tabs') {
    const tabsBody = loaded.body;
    const requestedId = tabsBody.selectedId ?? localTabId;
    const activeId = requestedId ?? tabsBody.defaultSelectedId ?? tabsBody.items[0].id;
    const activeTab = tabsBody.items.find((tab) => tab.id === activeId) ?? tabsBody.items[0];
    const tabBleed = activeTab.bleed ?? 'inset';
    const tabAside = activeTab.aside ?? loaded.aside;

    return (
      <RecordLayout
        backLabel={backLabel}
        backHref={backHref}
        {...(onBack !== undefined && { onBack })}
        title={loaded.title}
        icon={loaded.icon}
        titleRef={loaded.titleRef}
        actions={headerActions}
        hasTabActionsSlot={tabBleed === 'full'}
        tabs={{
          idPrefix: tabsId,
          label: tabsBody.label,
          items: tabsBody.items.map((tab) => ({ id: tab.id, label: tab.label })),
          selectedId: activeTab.id,
          onSelect: (next) => {
            if (tabsBody.selectedId === undefined) {
              setLocalTabId(next);
            }

            tabsBody.onSelectTab?.(next);
          },
        }}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
      >
        <div
          role="tabpanel"
          id={`${tabsId}-panel-${activeTab.id}`}
          aria-labelledby={`${tabsId}-tab-${activeTab.id}`}
          {...stylex.props(styles.tabPanel)}
        >
          {renderTabbedSurface(wrapRead(activeTab.content), tabBleed, tabAside)}
        </div>
      </RecordLayout>
    );
  }

  return (
    <RecordLayout
      backLabel={backLabel}
      backHref={backHref}
      {...(onBack !== undefined && { onBack })}
      title={loaded.title}
      icon={loaded.icon}
      titleRef={loaded.titleRef}
      actions={headerActions}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      {renderSingleBody(
        {
          body: loaded.body,
          description: loaded.description,
          metrics: loaded.metrics,
          hero: loaded.hero,
          aside: loaded.aside,
        },
        wrapRead,
      )}
    </RecordLayout>
  );
}

/** Internal compound parts exported only via `@mechane-ai/elements/unsafe` (`UnsafeRecordPage`). */
export const RecordPageParts = {
  Layout: RecordLayout,
  Body: RecordPageBody,
  Content: RecordPageInset,
  Header: RecordPageHeader,
  Aside: RecordPageAside,
};

/** Primary record detail archetype. Use `RecordPage.View` for full-page item inspection. */
export const RecordPage = { View: RecordPageView };
