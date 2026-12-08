import * as stylex from '@stylexjs/stylex';
import { ArrowLeft } from 'lucide-react';
import { Children } from 'react';
import type { ComponentProps, ReactNode, Ref } from 'react';
import { Heading, Muted } from '../../core/src/index.ts';
import { ReadView } from '../../feedback/src/index.ts';
import type { FreshnessState, ReadState } from '../../feedback/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { colors, controls, pageGeometry, radii, spacing, typography } from '../../foundations/src/tokens.stylex.ts';
import { ContentTabs } from '../../navigation/src/content-tabs.tsx';
import type { ContentTab } from '../../navigation/src/content-tabs.tsx';
import { RouteLink } from '../../navigation/src/index.ts';
import type { PageNavigationItem } from '../../navigation/src/index.ts';
import { frame } from './frame.stylex.ts';
import { PageTitle } from './page-context.tsx';
import { PageInset } from './page-inset.tsx';
import { PageLayout } from './page-layout.tsx';
import { renderPageActions } from './workspace-page.tsx';
import type { PageAction, PageActions, WorkspaceRouteTab } from './workspace-page.tsx';

const styles = stylex.create({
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

function RecordBackLink({ backLabel, backHref, onBack }: RecordBackProps): ReactNode {
  return (
    <RouteLink
      href={backHref}
      {...stylex.props(styles.back)}
      onClick={(event) => {
        if (onBack === undefined || event.defaultPrevented || event.button !== 0) {
          return;
        }

        const hasCommandModifier = event.metaKey || event.ctrlKey;
        const hasAlternateModifier = event.shiftKey || event.altKey;

        if (hasCommandModifier || hasAlternateModifier) {
          return;
        }

        event.preventDefault();
        onBack();
      }}
    >
      <ArrowLeft size={16} aria-hidden {...stylex.props(styles.backIcon)} />
      <span {...stylex.props(styles.backLabel)}>{backLabel}</span>
    </RouteLink>
  );
}

function RecordLayout<Item extends string>({
  navigation,
  scrollRestorationId,
  children,
  ...props
}: RecordBackProps & {
  readonly navigation?: ComponentProps<typeof PageLayout<Item>>['navigation'];
  readonly scrollRestorationId?: string | undefined;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <PageLayout
      showBreadcrumb
      actions={props.actions}
      title={<RecordBackLink {...props} />}
      navigation={navigation}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <div data-mechane-page="record">{children}</div>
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

export type RecordPageViewBody<TabId extends string = string> =
  | { readonly kind: 'single'; readonly content: ReactNode }
  | {
      readonly kind: 'tabs';
      readonly label: string;
      readonly items: readonly [ContentTab<TabId>, ContentTab<TabId>, ...ReadonlyArray<ContentTab<TabId>>];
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
    };

export type RecordPageViewAside = { readonly label?: string | undefined; readonly content: ReactNode };

export type RecordPageViewLoaded<TabId extends string = string> = RecordPageHeaderProps & {
  readonly action?: PageAction | undefined;
  readonly actions?: PageActions | undefined;
  readonly status?: ReactNode;
  readonly freshness?: FreshnessState | undefined;
  readonly metrics?: ReactNode;
  /** Optional primary media or replay surface displayed above the record body or tabs. */
  readonly hero?: ReactNode;
  readonly aside?: RecordPageViewAside | undefined;
  readonly body: RecordPageViewBody<TabId>;
};

export type RecordPageViewProps<Data = never, TabId extends string = string> = Omit<RecordBackProps, 'actions'> & {
  readonly scrollRestorationId?: string | undefined;
} & (
    | (RecordPageViewLoaded<TabId> & { readonly read?: never })
    | {
        readonly read: ReadState<Data>;
        readonly label?: string | undefined;
        readonly placeholder: ReactNode;
        readonly errorTitle?: string | undefined;
        readonly retryLabel?: string | undefined;
        readonly isCompact?: boolean | undefined;
        readonly hasDescription?: boolean | undefined;
        readonly render: (data: Data) => RecordPageViewLoaded<TabId>;
      }
  );

function renderRecordBodyContent<TabId extends string>(body: RecordPageViewBody<TabId>): ReactNode {
  if (body.kind === 'single') {
    return body.content;
  }

  if (body.kind === 'route-tabs') {
    return body.outlet;
  }

  return (
    <ContentTabs<TabId>
      label={body.label}
      items={body.items}
      {...(body.selectedId !== undefined && { selectedId: body.selectedId })}
      {...(body.defaultSelectedId !== undefined && { defaultSelectedId: body.defaultSelectedId })}
      {...(body.onSelectTab !== undefined && { onSelectTab: body.onSelectTab })}
    />
  );
}

/**
 * Primary record detail view with built-in inset, optional summary metrics, hero media slot, side properties column,
 * bounded typed actions, and single / tabbed / route-tabbed body — plus built-in async `read` handling.
 */
function RecordPageView<Data = never, TabId extends string = string>(
  props: RecordPageViewProps<Data, TabId>,
): ReactNode {
  const { backLabel, backHref, onBack, scrollRestorationId } = props;

  if (props.read !== undefined) {
    const read = props.read;
    const isColdPending = read.data === undefined && read.status === 'pending';

    if (read.data === undefined) {
      const hasBack = onBack !== undefined;
      const hasScrollId = scrollRestorationId !== undefined;
      const compactProp = props.isCompact === undefined ? {} : { isCompact: props.isCompact };
      const descProp = props.hasDescription === undefined ? {} : { hasDescription: props.hasDescription };
      const pendingHeader = isColdPending ? <RecordPageHeader isLoading {...compactProp} {...descProp} /> : null;
      const errorTitleProp = props.errorTitle === undefined ? {} : { errorTitle: props.errorTitle };
      const retryLabelProp = props.retryLabel === undefined ? {} : { retryLabel: props.retryLabel };

      return (
        <RecordLayout
          backLabel={backLabel}
          backHref={backHref}
          {...(hasBack && { onBack })}
          {...(hasScrollId && { scrollRestorationId })}
        >
          <RecordPageBody>
            <RecordPageInset>
              {pendingHeader}
              <ReadView
                label={props.label ?? `Loading ${backLabel}`}
                read={read}
                placeholder={props.placeholder}
                {...errorTitleProp}
                {...retryLabelProp}
                render={() => null}
              />
            </RecordPageInset>
          </RecordPageBody>
        </RecordLayout>
      );
    }

    const loaded = props.render(read.data);

    const headerActions = renderPageActions({
      action: loaded.action,
      actions: loaded.actions,
      status: loaded.status,
      freshness: loaded.freshness,
    });

    const navigation =
      loaded.body.kind === 'route-tabs'
        ? {
            label: loaded.body.label,
            items: loaded.body.tabs.map((tab): PageNavigationItem<TabId> => ({
              id: tab.id,
              label: tab.label,
              href: tab.href,
            })),
            selectedId: loaded.body.selectedId,
            onNavigate: (item: PageNavigationItem<TabId>) => {
              if (loaded.body.kind === 'route-tabs') {
                loaded.body.onNavigate?.(item.id);
              }
            },
          }
        : undefined;

    return (
      <RecordLayout
        backLabel={backLabel}
        backHref={backHref}
        {...(onBack !== undefined && { onBack })}
        actions={headerActions}
        {...(navigation !== undefined && { navigation })}
        {...(scrollRestorationId !== undefined && { scrollRestorationId })}
      >
        <RecordPageBody>
          <RecordPageInset>
            <RecordPageHeader
              title={loaded.title}
              description={loaded.description}
              meta={loaded.meta}
              icon={loaded.icon}
              {...(loaded.titleRef !== undefined && { titleRef: loaded.titleRef })}
              {...(loaded.isCompact !== undefined && { isCompact: loaded.isCompact })}
              {...(loaded.isLoading !== undefined && { isLoading: loaded.isLoading })}
              {...(loaded.hasDescription !== undefined && { hasDescription: loaded.hasDescription })}
            />
            {loaded.metrics !== undefined && loaded.metrics !== null && (
              <div data-mechane-block="summary">{loaded.metrics}</div>
            )}
            <div data-mechane-block="surface">
              <ReadView
                label={props.label ?? `Loading ${backLabel}`}
                read={read}
                placeholder={props.placeholder}
                {...(props.errorTitle !== undefined && { errorTitle: props.errorTitle })}
                {...(props.retryLabel !== undefined && { retryLabel: props.retryLabel })}
                render={() => (
                  <>
                    {loaded.hero}
                    {renderRecordBodyContent(loaded.body)}
                  </>
                )}
              />
            </div>
          </RecordPageInset>
          {loaded.aside !== undefined && (
            <RecordPageAside {...(loaded.aside.label !== undefined && { label: loaded.aside.label })}>
              {loaded.aside.content}
            </RecordPageAside>
          )}
        </RecordPageBody>
      </RecordLayout>
    );
  }

  const headerActions = renderPageActions({
    action: props.action,
    actions: props.actions,
    status: props.status,
    freshness: props.freshness,
  });

  const navigation =
    props.body.kind === 'route-tabs'
      ? {
          label: props.body.label,
          items: props.body.tabs.map((tab): PageNavigationItem<TabId> => ({
            id: tab.id,
            label: tab.label,
            href: tab.href,
          })),
          selectedId: props.body.selectedId,
          onNavigate: (item: PageNavigationItem<TabId>) => {
            if (props.body.kind === 'route-tabs') {
              props.body.onNavigate?.(item.id);
            }
          },
        }
      : undefined;

  return (
    <RecordLayout
      backLabel={backLabel}
      backHref={backHref}
      {...(onBack !== undefined && { onBack })}
      actions={headerActions}
      {...(navigation !== undefined && { navigation })}
      {...(scrollRestorationId !== undefined && { scrollRestorationId })}
    >
      <RecordPageBody>
        <RecordPageInset>
          <RecordPageHeader
            title={props.title}
            description={props.description}
            meta={props.meta}
            icon={props.icon}
            {...(props.titleRef !== undefined && { titleRef: props.titleRef })}
            {...(props.isCompact !== undefined && { isCompact: props.isCompact })}
            {...(props.isLoading !== undefined && { isLoading: props.isLoading })}
            {...(props.hasDescription !== undefined && { hasDescription: props.hasDescription })}
          />
          {props.metrics !== undefined && props.metrics !== null && (
            <div data-mechane-block="summary">{props.metrics}</div>
          )}
          <div data-mechane-block="surface">
            {props.hero}
            {renderRecordBodyContent(props.body)}
          </div>
        </RecordPageInset>
        {props.aside !== undefined && (
          <RecordPageAside {...(props.aside.label !== undefined && { label: props.aside.label })}>
            {props.aside.content}
          </RecordPageAside>
        )}
      </RecordPageBody>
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
