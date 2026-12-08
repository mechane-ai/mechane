import * as stylex from '@stylexjs/stylex';
import { CircleAlert } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { IconButton } from '../../core/src/index.ts';
import { SectionHeading } from '../../core/src/section-heading.tsx';
import { AsyncRegion } from '../../feedback/src/index.ts';
import { CollectionLayout } from '../../layout/src/collection-layout.tsx';
import { PageLayout } from '../../layout/src/page-layout.tsx';
import { renderPageAction } from '../../layout/src/workspace-page.tsx';
import type { PageAction } from '../../layout/src/workspace-page.tsx';
import { Popover } from '../../overlays/src/index.ts';
import { CollectionToolbar } from './collection-controls.tsx';
import type { CollectionFilter } from './collection-filters.tsx';
import { TableRows } from './data-table-rows.tsx';
import type { OptionalSelection, SortProperties, TableRowsProps } from './data-table-rows.tsx';
import { DataTablePlaceholder } from './data-table.tsx';
import type { CollectionSearch } from './query-controls.tsx';
import { controlledTableControls, useLocalTableQuery } from './table-query.tsx';
import type { ControlledTableQuery, LocalTableQuery } from './table-query.tsx';
import { useCollectionControls } from './use-collection-controls.tsx';
import type { CollectionControlsProps } from './use-collection-controls.tsx';

const styles = stylex.create({
  page: { display: 'flex', flexDirection: 'column', flex: '1 1 auto', minWidth: 0, minHeight: 0 },
  section: { minWidth: 0 },
});

/** Retain rows, including an empty result, only while the same dataset remains authorized. */
export type CollectionRead<Row> =
  | { readonly state: 'ready'; readonly rows: ReadonlyArray<Row> }
  | { readonly state: 'pending'; readonly rows?: ReadonlyArray<Row> }
  | { readonly state: 'failed'; readonly failure: ReactNode; readonly rows?: ReadonlyArray<Row> };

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
    | 'rowAction'
    | 'activeRowId'
    | 'focusRowId'
    | 'onRowHighlightChange'
    | 'hideHeaders'
    | 'rowSizing'
    | 'window'
    | 'footer'
    | 'endContent'
  > & {
    readonly title: string;
    readonly caption?: string;
    readonly read: CollectionRead<Row>;
    readonly action?: PageAction | undefined;
    readonly actions?: ReactNode;
    /** Approximate the initial page size when reserving the cold read's row geometry. */
    readonly placeholderRows?: number;
  };

export type CollectionPageProps<Row> = CollectionProps<Row> & {
  readonly navigation?: ComponentProps<typeof PageLayout>['navigation'];
};

export type CollectionSectionProps<Row> = CollectionProps<Row> & { readonly id?: string; readonly meta?: ReactNode };

type Surface =
  | { readonly kind: 'page'; readonly navigation: ComponentProps<typeof PageLayout>['navigation'] }
  | { readonly kind: 'section'; readonly id: string | undefined; readonly meta: ReactNode };

type QueryResult<Row> = {
  readonly rows: ReadonlyArray<Row>;
  readonly filters: ReadonlyArray<CollectionFilter>;
  readonly search: CollectionSearch | undefined;
  readonly isFiltered: boolean;
  readonly chips?: CollectionControlsProps['chips'];
};

const noRows: ReadonlyArray<never> = [];

/** A full-width primary list with its query in the page title. Supply controlled values for server-paged data. */
export function CollectionPage<Row extends object>({ navigation, ...props }: CollectionPageProps<Row>): ReactNode {
  return <Collection {...props} surface={{ kind: 'page', navigation }} />;
}

/** A full-width collection within a record or tab. Its title, query controls and rows share one geometry owner. */
export function CollectionSection<Row extends object>({ id, meta, ...props }: CollectionSectionProps<Row>): ReactNode {
  return <Collection {...props} surface={{ kind: 'section', id, meta }} />;
}

function Collection<Row extends object>(props: CollectionProps<Row> & { readonly surface: Surface }): ReactNode {
  const rows = props.read.rows ?? noRows;

  if (props.query.mode === 'local') {
    return <LocalCollection collection={props} rows={rows} query={props.query} surface={props.surface} />;
  }

  const result = { ...controlledTableControls(props.query), rows };

  return <CollectionFrame collection={props} result={result} surface={props.surface} />;
}

function LocalCollection<Row extends object>({
  collection,
  rows,
  query,
  surface,
}: {
  readonly collection: CollectionProps<Row>;
  readonly rows: ReadonlyArray<Row>;
  readonly query: LocalTableQuery<Row>;
  readonly surface: Surface;
}): ReactNode {
  const result = useLocalTableQuery(rows, query);

  return <CollectionFrame collection={collection} result={result} surface={surface} />;
}

function CollectionFrame<Row extends object>({
  collection,
  result,
  surface,
}: {
  readonly collection: CollectionProps<Row>;
  readonly result: QueryResult<Row>;
  readonly surface: Surface;
}): ReactNode {
  const {
    title,
    caption = title,
    read,
    action,
    actions,
    placeholderRows,
    empty,
    filteredEmpty,
    query,
    window: suppliedWindow,
    ...table
  } = collection;

  const window = suppliedWindow ?? (surface.kind === 'page' ? { height: 'fill' as const } : undefined);
  const viewport = window === undefined ? {} : { window };
  const hasRows = read.rows !== undefined;
  const canQuery = hasRows || query.mode === 'controlled';

  const controls = useCollectionControls({
    label: `${title} controls`,
    ...(result.search !== undefined && { search: result.search }),
    filters: result.filters,
    ...(result.chips !== undefined && { chips: result.chips }),
    isReady: canQuery,
    isPlaceholder: !canQuery && read.state === 'pending',
  });

  const headerActions = (
    <>
      <span data-mechane-collection-controls="">{controls.actions}</span>
      {renderPageAction(action)}
      {actions}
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

  const chips = controls.chips !== false && (
    <CollectionToolbar label="Applied filters">{controls.chips}</CollectionToolbar>
  );

  const body = <AsyncRegion label={`Loading ${title}`} placeholder={placeholder} {...region} />;

  if (surface.kind === 'page') {
    return (
      <div
        data-mechane-page="collection"
        data-mechane-bleed="full"
        data-mechane-block="collection"
        {...controls.findRegion}
        {...stylex.props(styles.page)}
      >
        <PageLayout title={title} actions={headerActions} navigation={surface.navigation}>
          <CollectionLayout header={chips}>{body}</CollectionLayout>
        </PageLayout>
      </div>
    );
  }

  return (
    <div
      data-mechane-bleed="full"
      data-mechane-block="collection"
      {...controls.findRegion}
      {...stylex.props(styles.section)}
    >
      <SectionHeading id={surface.id} title={title} meta={surface.meta} actions={headerActions} />
      {chips}
      {body}
    </div>
  );
}
