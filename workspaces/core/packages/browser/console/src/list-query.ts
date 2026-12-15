import { createQueryCodec } from '@mechane-ai/elements/collections';
import type { AtomicTableQuery } from '@mechane-ai/elements/collections';
import { listFilters } from '@mechane/console-data';
import type { ListKind } from '@mechane/console-data';
import { useNavigate } from '@tanstack/react-router';
import type { ConsoleLocation } from './types.ts';

const listLabels = { agents: 'agents', sessions: 'sessions', sessionEvidence: 'captures' } as const satisfies Readonly<
  Record<ListKind, string>
>;

export function useListQuery(kind: ListKind, location: ConsoleLocation): AtomicTableQuery {
  const navigate = useNavigate();
  const defaultValue = kind === 'agents' ? 'active' : '';
  const options = listFilters[kind].map((value) => ({ value, label: value.charAt(0).toUpperCase() + value.slice(1) }));

  const status = {
    id: 'filter',
    label: 'Status',
    defaultValue,
    options: defaultValue === '' ? [{ value: '', label: 'All' }, ...options] : options,
  };

  const codec = createQueryCodec({ filters: [status], params: { search: 'search' } });

  return {
    mode: 'atomic',
    value: codec.parse({ search: location.search, filter: location.filter }),
    search: { label: `Search ${listLabels[kind]}` },
    filters: [status],
    onQueryChange: (query) => {
      const params = codec.serialize(query);

      // Cursors belong to the previous query. Replacing keeps the session reader's Back distance intact.
      void navigate({
        to: '.',
        replace: true,
        resetScroll: false,
        search: (previous) => {
          const next = { ...previous };
          delete next.page;
          delete next.search;
          delete next.filter;

          return { ...next, ...Object.fromEntries(params) };
        },
        state: (previous) => ({ ...previous, managedPages: [] }),
      });
    },
  };
}
