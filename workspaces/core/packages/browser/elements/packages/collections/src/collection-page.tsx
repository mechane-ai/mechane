import * as stylex from '@stylexjs/stylex';
import { ArrowLeft, CircleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button, IconButton, RouteLink } from '../../core/src/index.ts';
import { SectionHeading } from '../../core/src/section-heading.tsx';
import { AsyncRegion } from '../../feedback/src/async-region.tsx';
import { EmptyState } from '../../feedback/src/index.ts';
import type { FreshnessState, ReadState } from '../../feedback/src/index.ts';
import { conditions } from '../../foundations/src/constants.stylex.ts';
import { useTabBarActionsSlot } from '../../foundations/src/tab-bar-actions-context.tsx';
import { colors, controls, spacing } from '../../foundations/src/tokens.stylex.ts';
import { CollectionLayout } from '../../layout/src/collection-layout.tsx';
import { PageLayout } from '../../layout/src/page-layout.tsx';
import { renderPageActions } from '../../layout/src/workspace-page.tsx';
import type { PageAction, PageActions } from '../../layout/src/workspace-page.tsx';
import { Popover } from '../../overlays/src/index.ts';
import { CollectionToolbar } from './collection-controls.tsx';
import type { CollectionFilter } from './collection-filters.tsx';
import { TableRows } from './data-table-rows.tsx';
import type { OptionalSelection, RowInteraction, SortProperties, TableRowsProps } from './data-table-rows.tsx';
import { DataTablePlaceholder } from './data-table.tsx';
import type { CollectionSearch } from './query-controls.tsx';
import { controlledTableControls, useLocalTableQuery } from './table-query.tsx';
import type { ControlledTableQuery, LocalTableQuery } from './table-query.tsx';
import { useCollectionControls } from './use-collection-controls.tsx';
import type { CollectionControlsProps } from './use-collection-controls.tsx';

const styles = stylex.create({
  page: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
  section: { minWidth: 0 },
  sectionFill: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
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
});

/** Retain rows, including an empty result, only while the same dataset remains authorized. */
export type CollectionRead<Row> =
  | { readonly state: 'ready'; readonly rows: ReadonlyArray<Row> }
  | { readonly state: 'pending'; readonly rows?: ReadonlyArray<Row> }
  | { readonly state: 'failed'; readonly failure: ReactNode; readonly rows?: ReadonlyArray<Row> };

/** Accepted read input for `CollectionPage` and `CollectionSection`: unified `ReadState` or `CollectionRead`. */
export type CollectionReadInput<Row> = CollectionRead<Row> | ReadState<ReadonlyArray<Row>>;

export type CollectionBack = {
  readonly label: string;
  readonly href: string;
  readonly onBack?: (() => void) | undefined;
};

type QueryProps<Row> =
  | { readonly query: LocalTableQuery<Row>; readonly pagination?: never; readonly onEndReached?: never }
  | ({ readonly query: ControlledTableQuery } & Pick<TableRowsProps<Row>, 'pagination' | 'onEndReached'>);

type CollectionProps<Row> = SortProperties<Row> &
  OptionalSelection<Row> &
  QueryProps<Row> &
  Pick<
    TableRowsProps<Row>,
    | 'getRowId'
    | 'empty'
    | 'filteredEmpty'
    | 'activeRowId'
    | 'focusRowId'
    | 'onRowHighlightChange'
    | 'hideHeaders'
    | 'rowSizing'
    | 'window'
    | 'footer'
    | 'endContent'
  > & {
    readonly rowAction: RowInteraction<Row>;
    readonly title: string;
    readonly caption?: string;
    readonly read: CollectionReadInput<Row>;
    /** Inline error heading used when `read` is a `ReadState` in the `'failed'` state. */
    readonly errorTitle?: string | undefined;
    readonly retryLabel?: string | undefined;
    readonly action?: PageAction | undefined;
    readonly actions?: PageActions | undefined;
    readonly status?: ReactNode;
    readonly freshness?: FreshnessState | undefined;
    /** Selection-scoped header actions displayed automatically when one or more rows are selected. */
    readonly selectionActions?: PageActions | undefined;
    /** Approximate the initial page size when reserving the cold read's row geometry. */
    readonly placeholderRows?: number;
  };

export type CollectionPageProps<Row> = CollectionProps<Row> & {
  readonly back?: CollectionBack | undefined;
  readonly navigation?: ComponentProps<typeof PageLayout>['navigation'];
};

export type CollectionSectionProps<Row> = CollectionProps<Row> & {
  readonly id?: string;
  readonly meta?: ReactNode;
  /** `flow` (default) sizes to content inside a record/tab; `fill` stretches to the full remaining viewport height. */
  readonly layout?: 'flow' | 'fill' | undefined;
  /** Force rendering the section heading even when hosted in a tabbed view with a tab-bar actions slot. */
  readonly showHeader?: boolean | undefined;
};

type Surface =
  | {
      readonly kind: 'page';
      readonly back: CollectionBack | undefined;
      readonly navigation: ComponentProps<typeof PageLayout>['navigation'];
    }
  | {
      readonly kind: 'section';
      readonly id: string | undefined;
      readonly meta: ReactNode;
      readonly layout: 'flow' | 'fill';
      readonly showHeader: boolean | undefined;
    };

type QueryResult<Row> = {
  readonly rows: ReadonlyArray<Row>;
  readonly filters: ReadonlyArray<CollectionFilter>;
  readonly search: CollectionSearch | undefined;
  readonly isFiltered: boolean;
  readonly chips?: CollectionControlsProps['chips'];
};

const noRows: ReadonlyArray<never> = [];

function normalizeCollectionRead<Row>(params: {
  readonly input: CollectionReadInput<Row>;
  readonly title: string;
  readonly errorTitle: string | undefined;
  readonly retryLabel: string | undefined;
}): CollectionRead<Row> {
  const { input, title, errorTitle, retryLabel } = params;

  if ('state' in input) {
    return input;
  }

  if (input.status === 'ready') {
    return { state: 'ready', rows: input.data };
  }

  if (input.status === 'pending') {
    return input.data === undefined ? { state: 'pending' } : { state: 'pending', rows: input.data };
  }

  const failure = (
    <EmptyState
      title={errorTitle ?? `Could not load ${title.toLowerCase()}`}
      action={
        input.onRetry === undefined ? undefined : (
          <Button variant="outline" density="compact" onClick={() => input.onRetry?.()}>
            {retryLabel ?? 'Retry'}
          </Button>
        )
      }
    >
      {input.message}
    </EmptyState>
  );

  return input.data === undefined ? { state: 'failed', failure } : { state: 'failed', failure, rows: input.data };
}

/** A full-width primary list with its query in the page title. Supply controlled values for server-paged data. */
export function CollectionPage<Row extends object>({
  back,
  navigation,
  ...props
}: CollectionPageProps<Row>): ReactNode {
  return <Collection {...props} surface={{ kind: 'page', back, navigation }} />;
}

/** A full-width collection within a record or tab. Its title, query controls and rows share one geometry owner. */
export function CollectionSection<Row extends object>({
  id,
  meta,
  layout = 'flow',
  showHeader,
  ...props
}: CollectionSectionProps<Row>): ReactNode {
  return <Collection {...props} surface={{ kind: 'section', id, meta, layout, showHeader }} />;
}

function Collection<Row extends object>(props: CollectionProps<Row> & { readonly surface: Surface }): ReactNode {
  const normalizedRead = normalizeCollectionRead({
    input: props.read,
    title: props.title,
    errorTitle: props.errorTitle,
    retryLabel: props.retryLabel,
  });

  const rows = normalizedRead.rows ?? noRows;

  if (props.query.mode === 'local') {
    return (
      <LocalCollection
        collection={props}
        read={normalizedRead}
        rows={rows}
        query={props.query}
        surface={props.surface}
      />
    );
  }

  const result = { ...controlledTableControls(props.query), rows };

  return <CollectionFrame collection={props} read={normalizedRead} result={result} surface={props.surface} />;
}

function LocalCollection<Row extends object>({
  collection,
  read,
  rows,
  query,
  surface,
}: {
  readonly collection: CollectionProps<Row>;
  readonly read: CollectionRead<Row>;
  readonly rows: ReadonlyArray<Row>;
  readonly query: LocalTableQuery<Row>;
  readonly surface: Surface;
}): ReactNode {
  const result = useLocalTableQuery(rows, query);

  return <CollectionFrame collection={collection} read={read} result={result} surface={surface} />;
}

function CollectionFrame<Row extends object>({
  collection,
  read,
  result,
  surface,
}: {
  readonly collection: CollectionProps<Row>;
  readonly read: CollectionRead<Row>;
  readonly result: QueryResult<Row>;
  readonly surface: Surface;
}): ReactNode {
  const {
    title,
    caption = title,
    read: _rawRead,
    errorTitle: _errorTitle,
    retryLabel: _retryLabel,
    action,
    actions,
    status,
    freshness,
    selectionActions,
    placeholderRows,
    empty,
    filteredEmpty,
    query,
    window: suppliedWindow,
    ...table
  } = collection;

  const tabBarSlot = useTabBarActionsSlot();
  const isFillViewport = surface.kind === 'page' || surface.layout === 'fill';
  const window = suppliedWindow ?? (isFillViewport ? { height: 'fill' as const } : undefined);
  const viewport = window === undefined ? {} : { window };
  const hasRows = read.rows !== undefined;
  const canQuery = hasRows || query.mode === 'controlled';
  const hasSelection = table.selectedIds !== undefined && table.selectedIds.size > 0;

  const collectionControls = useCollectionControls({
    label: `${title} controls`,
    ...(result.search !== undefined && { search: result.search }),
    filters: result.filters,
    ...(result.chips !== undefined && { chips: result.chips }),
    isReady: canQuery,
    isPlaceholder: !canQuery && read.state === 'pending',
  });

  const activeActions = hasSelection && selectionActions !== undefined ? selectionActions : actions;

  const typedHeaderActions = renderPageActions({
    action: hasSelection && selectionActions !== undefined ? undefined : action,
    actions: activeActions,
    status,
    freshness,
  });

  const headerActions = (
    <>
      <span data-mechane-collection-controls="">{collectionControls.actions}</span>
      {typedHeaderActions}
      {hasRows && read.state === 'failed' && (
        <Popover.Root>
          <Popover.Trigger render={<IconButton aria-label={`Could not refresh ${title}`} />}>
            <CircleAlert size={16} aria-hidden />
          </Popover.Trigger>
          <Popover.Popup align="end">
            <Popover.Title>Refresh failed</Popover.Title>
            {read.failure}
          </Popover.Popup>
        </Popover.Root>
      )}
    </>
  );

  const placeholder = (
    <DataTablePlaceholder
      caption={caption}
      columns={table.columns}
      hasSelectionColumn={table.selectedIds !== undefined}
      footer={table.footer}
      {...(table.pagination !== undefined && { pagination: table.pagination })}
      {...(table.hideHeaders !== undefined && { hideHeaders: table.hideHeaders })}
      {...(placeholderRows !== undefined && { rows: placeholderRows })}
      {...(table.rowSizing !== undefined && { rowSizing: table.rowSizing })}
      {...viewport}
    />
  );

  const region =
    !hasRows && read.state === 'pending'
      ? { state: 'pending' as const }
      : !hasRows && read.state === 'failed'
        ? { state: 'failed' as const, children: read.failure }
        : {
            state: 'ready' as const,
            children: (
              <TableRows
                {...table}
                {...viewport}
                caption={caption}
                hideCaption
                rows={result.rows}
                resultStatus={read.state}
                empty={result.isFiltered ? (filteredEmpty ?? 'No matching records.') : empty}
              />
            ),
          };

  const chips = collectionControls.chips !== false && (
    <CollectionToolbar label="Applied filters">{collectionControls.chips}</CollectionToolbar>
  );

  const body = <AsyncRegion label={`Loading ${title}`} placeholder={placeholder} {...region} />;

  if (surface.kind === 'page') {
    const pageTitle =
      surface.back === undefined ? (
        title
      ) : (
        <RouteLink
          href={surface.back.href}
          {...stylex.props(styles.back)}
          onClick={(event) => {
            const hasCommand = event.metaKey || event.ctrlKey;
            const hasAlternate = event.shiftKey || event.altKey;
            const isModified = hasCommand || hasAlternate;
            const isNotPrimary = event.defaultPrevented || event.button !== 0;

            if (surface.back?.onBack === undefined || isModified || isNotPrimary) {
              return;
            }

            event.preventDefault();
            surface.back.onBack();
          }}
        >
          <ArrowLeft size={16} aria-hidden {...stylex.props(styles.backIcon)} />
          <span {...stylex.props(styles.backLabel)}>{surface.back.label}</span>
        </RouteLink>
      );

    return (
      <div
        data-mechane-page="collection"
        data-mechane-bleed="full"
        data-mechane-block="collection"
        {...collectionControls.findRegion}
        {...stylex.props(styles.page)}
      >
        <PageLayout
          title={pageTitle}
          showBreadcrumb={surface.back !== undefined}
          actions={headerActions}
          navigation={surface.navigation}
        >
          <CollectionLayout header={chips}>{body}</CollectionLayout>
        </PageLayout>
      </div>
    );
  }

  const shouldHoistActions = tabBarSlot !== null && surface.showHeader !== true;

  return (
    <div
      data-mechane-surface="collection"
      data-mechane-bleed="full"
      data-mechane-block="collection"
      {...collectionControls.findRegion}
      {...stylex.props(surface.layout === 'fill' ? styles.sectionFill : styles.section)}
    >
      {shouldHoistActions ? (
        createPortal(headerActions, tabBarSlot)
      ) : (
        <SectionHeading id={surface.id} title={title} meta={surface.meta} actions={headerActions} />
      )}
      {surface.layout === 'fill' ? (
        <CollectionLayout header={chips}>{body}</CollectionLayout>
      ) : (
        <>
          {chips}
          {body}
        </>
      )}
    </div>
  );
}
