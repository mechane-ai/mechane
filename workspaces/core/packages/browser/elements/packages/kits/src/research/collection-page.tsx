import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import {
  CollectionToolbar,
  DataTable,
  DataTablePlaceholder,
  TableQueryFrame,
  useCollectionControls,
  useLocalTableQuery,
} from '../../../collections/src/index.ts';
import type {
  DataTableColumn,
  DataTableRowAction,
  DataTableSort,
  DataTableSortDetails,
  LocalTableQuery,
} from '../../../collections/src/index.ts';
import { SectionHeading } from '../../../core/src/index.ts';
import { AsyncRegion, EmptyState } from '../../../feedback/src/index.ts';
import { SegmentedControl } from '../../../forms/src/index.ts';
import { CollectionLayout, PageInset, PageLayout, Workbench } from '../../../layout/src/index.ts';

const styles = stylex.create({
  frame: { flex: '1 1 auto', minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' },
  section: { minWidth: 0, display: 'flex', flexDirection: 'column' },
});

const DEFAULT_PLACEHOLDER_ROWS = 8;

export type CollectionStatus = 'loading' | 'ready' | 'failed';

/** A named scope partition shown as a segmented switcher in the collection header with live item counts. */
export type CollectionScope<Row> = {
  readonly id: string;
  readonly label: string;
  readonly match: (row: Row) => boolean;
};

type SortableColumns<Row> =
  | {
      readonly columns: ReadonlyArray<DataTableColumn<Row>>;
      readonly sort: DataTableSort | undefined;
      readonly onSortChange: (sort: DataTableSort | undefined, details: DataTableSortDetails) => void;
    }
  | {
      readonly columns: ReadonlyArray<DataTableColumn<Row> & { readonly canSort?: false }>;
      readonly sort?: never;
      readonly onSortChange?: never;
    };

type SharedCollectionProps<Row extends object> = SortableColumns<Row> & {
  readonly title: string;
  readonly caption?: string;
  readonly rows: ReadonlyArray<Row>;
  readonly getRowId: (row: Row) => string;
  /** Local full-text search accessor, or an explicit exception reason when search is omitted. */
  readonly search: LocalTableQuery<Row>['search'];
  /** Local filter dimensions rendered in the top toolbar filter menu, or an explicit exception reason. */
  readonly filters: LocalTableQuery<Row>['filters'];
  /** Optional custom row transformer (e.g. sorting) applied after local search and filtering. */
  readonly transformRows?: (rows: ReadonlyArray<Row>) => ReadonlyArray<Row>;
  /** Optional segmented scopes (e.g. Active / All) that partition rows before local search and filtering. */
  readonly scopes?: ReadonlyArray<CollectionScope<Row>> | undefined;
  readonly defaultScopeId?: string | undefined;
  readonly actions?: ReactNode;
  readonly notice?: ReactNode;
  readonly rowAction?: DataTableRowAction<Row> | undefined;
  readonly activeRowId?: string | undefined;
  readonly rowSizing?: 'fixed' | 'content' | undefined;
  readonly empty: ReactNode;
  readonly filteredEmpty?: ReactNode;
  /** Read lifecycle state: `'loading'` reserves geometry with `DataTablePlaceholder` inside `AsyncRegion`. */
  readonly status?: CollectionStatus;
  readonly failure?: ReactNode;
  readonly placeholderRows?: number;
};

export type CollectionPageProps<Row extends object> = SharedCollectionProps<Row> & {
  readonly navigation?: ComponentProps<typeof PageLayout>['navigation'];
  /** Optional right-hand inspector pane rendered inside a resizable Workbench split when open. */
  readonly inspector?: { readonly label: string; readonly content: ReactNode } | undefined;
};

export type CollectionSectionProps<Row extends object> = SharedCollectionProps<Row> & {
  readonly id?: string;
  readonly meta?: ReactNode;
};

function useCollectionFrame<Row extends object>({
  title,
  caption,
  rows,
  getRowId,
  columns,
  sort,
  onSortChange,
  search,
  filters,
  transformRows,
  scopes,
  defaultScopeId,
  rowAction,
  activeRowId,
  rowSizing,
  empty,
  filteredEmpty,
  status = 'ready',
  failure,
  placeholderRows = DEFAULT_PLACEHOLDER_ROWS,
}: SharedCollectionProps<Row>) {
  const isLoading = status === 'loading';
  const isFailed = status === 'failed';
  const isReady = status === 'ready';
  const firstScopeId = scopes?.[0]?.id ?? '';
  const [selectedScopeId, setSelectedScopeId] = useState<string>(() => defaultScopeId ?? firstScopeId);

  const activeScope =
    scopes === undefined || scopes.length === 0
      ? undefined
      : (scopes.find((scope) => scope.id === selectedScopeId) ?? scopes[0]);

  const scopedRows = activeScope === undefined ? rows : rows.filter(activeScope.match);

  const scopeControl =
    scopes === undefined || scopes.length <= 1 ? null : (
      <SegmentedControl.Root
        aria-label={`${title} scope`}
        value={activeScope?.id ?? firstScopeId}
        onValueChange={(value) => setSelectedScopeId(value)}
      >
        {scopes.map((scope) => (
          <SegmentedControl.Item key={scope.id} value={scope.id}>
            {isLoading ? scope.label : `${scope.label} (${rows.filter(scope.match).length})`}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl.Root>
    );

  const query = useLocalTableQuery(scopedRows, { mode: 'local', search, filters });

  const {
    actions: controlActions,
    chips,
    findRegion,
  } = useCollectionControls({
    label: `${title} controls`,
    ...(query.search !== undefined && { search: query.search }),
    filters: query.filters,
    isPlaceholder: isLoading,
    isReady,
  });

  const visibleRows = transformRows === undefined ? query.rows : transformRows(query.rows);
  const tableCaption = caption ?? title;
  const hasSearchCapability = typeof search === 'function';
  const hasFilterCapability = !('reason' in filters);

  const sharedTableProps = {
    caption: tableCaption,
    hideCaption: true,
    rows: visibleRows,
    getRowId,
    query: { mode: 'frame' as const },
    ...(rowAction !== undefined && { rowAction }),
    ...(activeRowId !== undefined && { activeRowId }),
    ...(rowSizing !== undefined && { rowSizing }),
    empty,
    ...(filteredEmpty !== undefined && { filteredEmpty }),
  };

  const table =
    onSortChange === undefined ? (
      <DataTable {...sharedTableProps} columns={columns} />
    ) : (
      <DataTable {...sharedTableProps} columns={columns} sort={sort} onSortChange={onSortChange} />
    );

  const placeholder = (
    <DataTablePlaceholder
      caption={tableCaption}
      hideCaption
      columns={columns}
      rows={placeholderRows}
      {...(rowSizing !== undefined && { rowSizing })}
    />
  );

  const failureContent = failure ?? (
    <PageInset>
      <EmptyState role="alert" title={`Could not load ${title.toLowerCase()}.`} />
    </PageInset>
  );

  const content = isLoading ? (
    <AsyncRegion state="pending" label={title} placeholder={placeholder} />
  ) : (
    <AsyncRegion state={isFailed ? 'failed' : 'ready'} label={title} placeholder={placeholder}>
      {isFailed ? failureContent : table}
    </AsyncRegion>
  );

  return {
    scopeControl,
    controlActions,
    chips,
    findRegion,
    content,
    frameProps: {
      search: hasSearchCapability ? (true as const) : search,
      filters: hasFilterCapability ? (true as const) : filters,
      isFiltered: query.isFiltered,
    },
  };
}

/**
 * Full-width collection page Lego block: wires `PageLayout`, top-bar search and filter controls (`/` and `⌘F`), active
 * filter chips, `AsyncRegion` + `DataTablePlaceholder` loading states, edge-to-edge `CollectionLayout`, and an optional
 * resizable `Workbench` inspector.
 */
export function CollectionPage<Row extends object>(props: CollectionPageProps<Row>): ReactNode {
  const { title, navigation, actions, notice, inspector } = props;

  const { scopeControl, controlActions, chips, findRegion, content, frameProps } = useCollectionFrame(props);

  const hasNotice = notice !== undefined && notice !== null;

  const headerActions = (
    <>
      {scopeControl}
      {navigation === undefined && controlActions}
      {actions}
    </>
  );

  const body = (
    <CollectionLayout
      header={
        <>
          {hasNotice && <PageInset>{notice}</PageInset>}
          {chips !== false && <CollectionToolbar label="Applied filters">{chips}</CollectionToolbar>}
        </>
      }
    >
      {content}
    </CollectionLayout>
  );

  return (
    <TableQueryFrame {...frameProps}>
      <section {...findRegion} {...stylex.props(styles.frame)}>
        <PageLayout
          title={title}
          actions={headerActions}
          navigation={
            navigation === undefined
              ? undefined
              : {
                  ...navigation,
                  actions: (
                    <>
                      {controlActions}
                      {navigation.actions}
                    </>
                  ),
                }
          }
        >
          <Workbench inspector={inspector}>{body}</Workbench>
        </PageLayout>
      </section>
    </TableQueryFrame>
  );
}

/**
 * Full-width collection section for tabbed or multi-section views. Wires `SectionHeading`, top-bar search and filters,
 * active filter chips, `AsyncRegion` loading placeholders, and edge-to-edge `DataTable`.
 */
export function CollectionSection<Row extends object>(props: CollectionSectionProps<Row>): ReactNode {
  const { id, title, meta, actions, notice } = props;

  const { scopeControl, controlActions, chips, findRegion, content, frameProps } = useCollectionFrame(props);

  const hasNotice = notice !== undefined && notice !== null;

  return (
    <TableQueryFrame {...frameProps}>
      <section {...findRegion} aria-label={title} {...stylex.props(styles.section)}>
        <SectionHeading
          {...(id !== undefined && { id })}
          title={title}
          meta={meta}
          actions={
            <>
              {scopeControl}
              {controlActions}
              {actions}
            </>
          }
        />
        {hasNotice && <PageInset>{notice}</PageInset>}
        {chips !== false && <CollectionToolbar label="Applied filters">{chips}</CollectionToolbar>}
        {content}
      </section>
    </TableQueryFrame>
  );
}
