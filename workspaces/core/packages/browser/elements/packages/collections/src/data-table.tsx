import * as stylex from '@stylexjs/stylex';
import type { ReactNode } from 'react';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { CollectionToolbar } from './collection-controls.tsx';
import type { CollectionFilter } from './collection-filters.tsx';
import { frameStyles } from './data-table-layout.tsx';
import type { DataTableColumnLayout } from './data-table-layout.tsx';
import { TableRows } from './data-table-rows.tsx';
import type { RowInteraction, TableRowsProps } from './data-table-rows.tsx';
import { tableStyles as styles } from './data-table-styles.ts';
import type { CollectionSearch } from './query-controls.tsx';
import {
  checkTableQueryException,
  controlledTableControls,
  TableQueryFrame,
  useFrameTableQuery,
  useLocalTableQuery,
} from './table-query.tsx';
import type { LocalTableQuery, TableQuery, TableQueryException } from './table-query.tsx';
import { useCollectionControls } from './use-collection-controls.tsx';
import type { CollectionControlsProps } from './use-collection-controls.tsx';

export type StaticTableQuery = { readonly mode: 'static' } & TableQueryException;

export type DataTablePlaceholderProps = Pick<
  DataTableProps<object>,
  'caption' | 'hideCaption' | 'hideHeaders' | 'rowSizing' | 'window' | 'footer' | 'pagination'
> & {
  readonly columns: ReadonlyArray<DataTableColumnLayout & { readonly shouldTruncate?: boolean }>;
  readonly rows?: number;
  readonly hasSelectionColumn?: boolean;
};

export function DataTablePlaceholder({
  columns,
  rows = 3,
  hideCaption = true,
  ...props
}: DataTablePlaceholderProps): ReactNode {
  const sizing = typeof props.window?.height === 'string' ? props.window.height : 'content';
  const positions = Array.from({ length: rows }, (_, index) => ({ id: String(index) }));

  const placeholders = columns.map(({ placeholder, ...column }) => ({
    ...column,
    cell: () => placeholder ?? <SkeletonText width="60%" />,
  }));

  return (
    <div aria-hidden inert {...stylex.props(frameStyles[sizing], styles.placeholder)}>
      <TableRows
        {...props}
        hideCaption={hideCaption}
        isPlaceholder
        rows={positions}
        getRowId={(position) => position.id}
        columns={placeholders}
        empty={null}
      />
    </div>
  );
}

/**
 * Props for a static breakdown `DataTable` (no search or filter controls). For searchable or filterable collections,
 * use `CollectionPage` or `CollectionSection` so query controls attach to the title header.
 */
export type DataTableProps<Row> = TableRowsProps<Row> & {
  readonly query: StaticTableQuery;
  readonly rowAction: RowInteraction<Row>;
};

/**
 * Full-width static breakdown table for small finite lists without search or filters. Searchable/filterable lists must
 * use `CollectionPage` or `CollectionSection`.
 */
export function DataTable<Row extends object>({ query, ...table }: DataTableProps<Row>): ReactNode {
  checkTableQueryException(query);

  const sizing = typeof table.window?.height === 'string' ? table.window.height : 'content';

  return (
    <div data-mechane-surface="table" {...stylex.props(frameStyles[sizing])}>
      <TableQueryFrame>
        <TableRows {...table} />
      </TableQueryFrame>
    </div>
  );
}

/** Queried DataTable props retained for `@mechane-ai/elements/unsafe` (`UnsafeDataTable`). */
export type QueriedDataTableProps<Row> = TableRowsProps<Row> &
  (
    | { readonly query: TableQuery<Row>; readonly onEndReached?: never; readonly pagination?: never }
    | { readonly query: Exclude<TableQuery<Row>, LocalTableQuery<Row>> }
  );

/** Queried DataTable implementation exported only via `@mechane-ai/elements/unsafe`. */
export function QueriedDataTable<Row extends object>({ query, ...table }: QueriedDataTableProps<Row>): ReactNode {
  switch (query.mode) {
    case 'local':
      if (table.onEndReached !== undefined || table.pagination !== undefined) {
        throw new Error('Local table queries require all rows. Use a controlled or frame query for a paged source.');
      }

      return <LocalTable query={query} table={table} />;
    case 'controlled':
      return (
        <QueriedTable
          table={{ ...table, filteredEmpty: table.filteredEmpty ?? table.empty }}
          {...controlledTableControls(query)}
        />
      );
    case 'frame':
      return <FrameTable table={table} />;
    case 'static':
      checkTableQueryException(query);

      return (
        <TableQueryFrame>
          <TableRows {...table} />
        </TableQueryFrame>
      );
  }
}

function FrameTable<Row extends object>({ table }: { table: TableRowsProps<Row> }): ReactNode {
  const isFiltered = useFrameTableQuery();

  return (
    <TableQueryFrame>
      <TableRows {...table} empty={isFiltered ? (table.filteredEmpty ?? 'No matching records.') : table.empty} />
    </TableQueryFrame>
  );
}

function LocalTable<Row extends object>({
  query,
  table,
}: {
  query: LocalTableQuery<Row>;
  table: TableRowsProps<Row>;
}): ReactNode {
  const { rows, search, filters, isFiltered } = useLocalTableQuery(table.rows, query);

  return <QueriedTable table={{ ...table, rows }} search={search} filters={filters} isFiltered={isFiltered} />;
}

function QueriedTable<Row extends object>({
  table,
  search,
  filters,
  chips,
  isFiltered,
}: {
  table: TableRowsProps<Row>;
  search: CollectionSearch | undefined;
  filters: ReadonlyArray<CollectionFilter>;
  chips?: CollectionControlsProps['chips'];
  isFiltered: boolean;
}): ReactNode {
  const queryControls = useCollectionControls({
    ...(search !== undefined && { search }),
    filters,
    ...(chips !== undefined && { chips }),
    isReady: true,
    label: table.caption,
  });

  const hasControls = search !== undefined || filters.length > 0 || queryControls.chips !== false;

  return (
    <TableQueryFrame>
      <div
        {...queryControls.findRegion}
        {...stylex.props(frameStyles[typeof table.window?.height === 'string' ? table.window.height : 'content'])}
      >
        {hasControls && (
          <div data-mechane-collection-controls="">
            <CollectionToolbar label={`${table.caption} controls`} actions={queryControls.actions}>
              {queryControls.chips}
            </CollectionToolbar>
          </div>
        )}
        <TableRows {...table} empty={isFiltered ? (table.filteredEmpty ?? 'No matching records.') : table.empty} />
      </div>
    </TableQueryFrame>
  );
}
