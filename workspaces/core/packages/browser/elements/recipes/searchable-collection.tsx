import { CollectionPage } from '@mechane-ai/elements/collections';
import type { DataTableColumn, DataTableSort } from '@mechane-ai/elements/collections';
import { mapReadState } from '@mechane-ai/elements/feedback';
import type { FreshnessState, ReadState } from '@mechane-ai/elements/feedback';

export type Worker = { readonly id: string; readonly name: string; readonly status: string };

export type WorkerQuery = {
  readonly text: string;
  readonly status: string;
  readonly page: number;
  readonly sort: DataTableSort | undefined;
};

export type WorkerPage = { readonly rows: ReadonlyArray<Worker>; readonly number: number; readonly hasNext: boolean };

export type WorkerRead = ReadState<WorkerPage>;

type CollectionProps = {
  readonly query: WorkerQuery;
  readonly result: WorkerRead;
  readonly onQueryChange: (query: WorkerQuery) => void;
  readonly workerHref: (worker: Worker) => string;
  readonly onOpen?: (worker: Worker) => void;
  readonly freshness?: FreshnessState | undefined;
};

const columns = [
  { id: 'name', label: 'Worker', role: 'primary', canSort: true, cell: (worker) => worker.name },
  { id: 'status', label: 'Status', role: 'status', cell: (worker) => worker.status },
] satisfies ReadonlyArray<DataTableColumn<Worker>>;

function deriveFreshness(result: WorkerRead): FreshnessState | undefined {
  if (result.data === undefined) {
    return undefined;
  }

  if (result.status === 'pending') {
    return { state: 'syncing' };
  }

  if (result.status === 'failed') {
    return result.onRetry === undefined
      ? undefined
      : { state: 'stale', message: result.message, onRetry: result.onRetry };
  }

  return { state: 'live' };
}

/**
 * Build a board feed, list, or server-paged collection with search, filters, and live Freshness in its header, plus
 * links to records. The route owns query state. The server authorizes, filters and sorts before paging.
 */
export function SearchableCollection({ query, result, onQueryChange, workerHref, onOpen, freshness }: CollectionProps) {
  const page = result.data;
  const isReady = result.status === 'ready';
  const headerFreshness = freshness ?? deriveFreshness(result);

  return (
    <CollectionPage
      title="Workers"
      read={mapReadState(result, (current) => current.rows)}
      {...(headerFreshness !== undefined && { freshness: headerFreshness })}
      errorTitle="Could not load workers"
      columns={columns}
      getRowId={(worker) => worker.id}
      query={{
        mode: 'controlled',
        search: {
          label: 'Find workers',
          value: query.text,
          onChange: (text) => onQueryChange({ ...query, text, page: 1 }),
        },
        filters: [
          {
            id: 'status',
            label: 'Status',
            defaultValue: '',
            value: query.status,
            options: [
              { value: '', label: 'All statuses' },
              { value: 'Available', label: 'Available' },
              { value: 'Busy', label: 'Busy' },
            ],
            onChange: (status) => onQueryChange({ ...query, status, page: 1 }),
          },
        ],
      }}
      sort={query.sort}
      onSortChange={(sort) => onQueryChange({ ...query, sort, page: 1 })}
      rowAction={{
        label: (worker) => `Open ${worker.name}`,
        href: workerHref,
        ...(onOpen !== undefined && { onActivate: onOpen }),
      }}
      {...(page !== undefined && {
        pagination: {
          description: `Page ${page.number}`,
          previous: {
            disabled: !isReady || query.page <= 1,
            onClick: () => onQueryChange({ ...query, page: query.page - 1 }),
          },
          next: {
            disabled: !isReady || !page.hasNext,
            onClick: () => onQueryChange({ ...query, page: query.page + 1 }),
          },
        },
      })}
      empty="No workers yet."
      filteredEmpty="No workers match your search or filters."
    />
  );
}
