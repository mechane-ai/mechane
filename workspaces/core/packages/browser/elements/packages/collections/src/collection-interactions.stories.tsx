import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { EmptyState } from '../../feedback/src/index.ts';
import { PageLayout } from '../../layout/src/page-layout.tsx';
import { CollectionPage, CollectionSection } from './collection-page.tsx';
import type { CollectionRead } from './collection-page.tsx';
import type { DataTableColumn } from './data-table-layout.tsx';

type RecordRow = { readonly id: string; readonly name: string; readonly status: string };
type CollectionExampleProps = { readonly state?: 'ready' | 'pending' | 'failed'; readonly hasNavigation?: boolean };

const records = [
  { id: 'design', name: 'Design', status: 'active' },
  { id: 'engineering', name: 'Engineering', status: 'active' },
  { id: 'research', name: 'Research', status: 'archived' },
];

const columns = [
  { id: 'name', label: 'Project', role: 'primary', cell: (record) => record.name },
  { id: 'status', label: 'Status', role: 'status', cell: (record) => record.status },
] satisfies ReadonlyArray<DataTableColumn<RecordRow>>;

const query = {
  mode: 'local',
  search: (row: RecordRow) => row.name,
  filters: [{ id: 'status', label: 'Status', value: (row: RecordRow) => row.status }],
} as const;

const table = {
  query,
  columns,
  getRowId: (row: RecordRow) => row.id,
  rowAction: { href: (row: RecordRow) => `#projects/${row.id}`, label: (row: RecordRow) => `Open ${row.name}` },
  empty: 'No projects.',
};

function CollectionExample({ state = 'ready', hasNavigation = false }: CollectionExampleProps): ReactNode {
  const [view, setView] = useState('projects');

  const read: CollectionRead<RecordRow> =
    state === 'failed'
      ? { state, failure: <EmptyState role="alert" title="Projects unavailable" /> }
      : state === 'pending'
        ? { state }
        : { state, rows: records };

  return (
    <CollectionPage
      {...table}
      title="Projects"
      read={read}
      navigation={
        hasNavigation
          ? {
              selectedId: view,
              onNavigate: ({ id }) => setView(id),
              items: [
                { id: 'projects', label: 'Projects', href: '#projects' },
                { id: 'archive', label: 'Archive', href: '#archive' },
              ],
            }
          : undefined
      }
    />
  );
}

const meta = { title: 'Collections/Interactions', render: () => <CollectionExample /> } satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;

export const Collection: Story = {};
export const Navigation: Story = { render: () => <CollectionExample hasNavigation /> };
export const Pending: Story = { render: () => <CollectionExample hasNavigation state="pending" /> };
export const Failed: Story = { render: () => <CollectionExample hasNavigation state="failed" /> };

export const IndependentCollections: Story = {
  render: () => (
    <PageLayout title="Workspace">
      <CollectionSection {...table} title="Projects" read={{ state: 'ready', rows: records }} />
      <CollectionSection {...table} title="Related projects" read={{ state: 'ready', rows: records }} />
    </PageLayout>
  ),
};

function RetainedSearchExample(): ReactNode {
  const [isRefreshing, setRefreshing] = useState(false);

  return (
    <CollectionPage
      {...table}
      title="Projects"
      read={{ state: isRefreshing ? 'pending' : 'ready', rows: records }}
      action={{
        kind: 'action',
        label: isRefreshing ? 'Finish update' : 'Simulate update',
        onAction: () => setRefreshing(!isRefreshing),
      }}
    />
  );
}

export const RetainedSearch: Story = { render: () => <RetainedSearchExample /> };
