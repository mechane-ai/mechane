import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { useState } from 'react';
import { BarChart, BarChartPlaceholder } from '../../charts/src/cartesian/index.ts';
import { ChartSeriesMarker } from '../../charts/src/index.ts';
import { QueriedDataTable } from '../../collections/src/data-table.tsx';
import { CollectionPage, DataTablePlaceholder, DataTableText } from '../../collections/src/index.ts';
import type { DataTableColumn } from '../../collections/src/index.ts';
import { TableQueryFrame, useLocalTableQuery } from '../../collections/src/table-query.tsx';
import { useCollectionControls } from '../../collections/src/use-collection-controls.tsx';
import { Button } from '../../core/src/index.ts';
import { AsyncRegion } from '../../feedback/src/async-region.tsx';
import { EmptyState, Meter } from '../../feedback/src/index.ts';
import { CollectionLayout } from './collection-layout.tsx';
import { PageSection } from './page-layout.tsx';

const records = Array.from({ length: 80 }, (_, index) => ({
  id: String(index),
  name: `Example record ${index + 1}`,
  count: index + 1,
  status: index % 3 === 0 ? 'Archived' : 'Active',
}));

const columns = [
  { id: 'name', label: 'Record', role: 'primary', cell: (row) => row.name },
  { id: 'status', label: 'Status', role: 'text', cell: (row) => row.status },
  { id: 'count', label: 'Count', role: 'number', cell: (row) => row.count },
] satisfies ReadonlyArray<DataTableColumn<(typeof records)[number]>>;

const styles = stylex.create({ frame: { height: '100dvh', display: 'flex', flexDirection: 'column', minHeight: 0 } });

const meta = {
  title: 'Layout/CollectionLayout',
  component: CollectionLayout,
  decorators: [
    (Story) => (
      <div {...stylex.props(styles.frame)}>
        <Story />
      </div>
    ),
  ],
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Start with FullHeight for a primary searchable collection: the header owns its controls, and DataTable fills the available viewport. Start with ShortReport for a measure followed by finite full-width contributors: PageSection owns its summary inset, and table cells own row insets. Pointer or keyboard row inspection highlights the supplied series without selecting or querying it. Omit summary for table-only sections. Use RecordPage for one record and its task navigation. The application prepares rows, query state, permissions and retained results. Loading and Failed show initial reads; a refresh keeps the ready composition mounted. Use ContentTabs for local panels, PageNavigation for destinations, and ViewStack when inactive content must stay mounted.',
      },
    },
  },
} satisfies Meta<typeof CollectionLayout>;

export default meta;
type Story = StoryObj;

type ReadState = 'ready' | 'pending' | 'failed' | 'empty';

function CollectionExample({ initialState = 'ready' }: { readonly initialState?: ReadState }) {
  const [state, setState] = useState(initialState);

  const read =
    state === 'failed'
      ? {
          state,
          failure: (
            <EmptyState
              title="Records unavailable"
              action={<Button onClick={() => setState('ready')}>Retry records</Button>}
            />
          ),
        }
      : state === 'pending'
        ? { state }
        : { state: 'ready' as const, rows: state === 'empty' ? [] : records };

  return (
    <CollectionPage
      title="Records"
      read={read}
      getRowId={(row) => row.id}
      rowAction={{ href: (row) => `#records/${row.id}`, label: (row) => `Open ${row.name}` }}
      columns={columns}
      query={{
        mode: 'local',
        search: (row) => row.name,
        filters: [{ id: 'status', label: 'Status', value: (row) => row.status }],
      }}
      empty="No records."
    />
  );
}

export const FullHeight: Story = { render: () => <CollectionExample /> };
export const Loading: Story = { render: () => <CollectionExample initialState="pending" /> };
export const Failed: Story = { render: () => <CollectionExample initialState="failed" /> };
export const Empty: Story = { render: () => <CollectionExample initialState="empty" /> };

const services = [
  { id: 'api', name: 'API', tone: 'series1', count: 60, values: [15, 20, 25] },
  { id: 'worker', name: 'Worker', tone: 'series2', count: 40, values: [10, 15, 15] },
] as const;

const categories = [
  { id: 'monday', label: 'Monday' },
  { id: 'tuesday', label: 'Tuesday' },
  { id: 'wednesday', label: 'Wednesday' },
];

type Service = (typeof services)[number];

function RecordReport({
  hasSummary = true,
  isPending = false,
}: {
  readonly hasSummary?: boolean;
  readonly isPending?: boolean;
}) {
  const [highlightedId, setHighlightedId] = useState<string>();

  const { rows, search, filters, isFiltered } = useLocalTableQuery(services, {
    mode: 'local',
    search: (row) => row.name,
    filters: [{ id: 'service', label: 'Service', value: (row) => row.name }],
  });

  const controls = useCollectionControls({ search, filters, isReady: !isPending });
  const series = rows.map((row) => ({ id: row.id, label: row.name, tone: row.tone, values: row.values }));

  const report = {
    meta: 'Monday–Wednesday · requests',
    seriesValues: Object.fromEntries(rows.map((row) => [row.id, isPending ? undefined : `${row.count} requests`])),
  };

  const reportColumns = [
    {
      id: 'name',
      label: 'Service',
      role: 'primary',
      cell: (row) => <DataTableText leading={<ChartSeriesMarker tone={row.tone} />}>{row.name}</DataTableText>,
    },
    { id: 'count', label: 'Requests', role: 'number', cell: (row) => row.count },
    {
      id: 'share',
      label: 'Share of all requests',
      role: 'number',
      cell: (row) => (
        <Meter
          label={`${row.name} share`}
          layout="inline"
          value={row.count}
          max={100}
          valueLabel={`${row.count}%`}
          tone={row.tone}
        />
      ),
    },
  ] satisfies ReadonlyArray<DataTableColumn<Service>>;

  const summary = hasSummary ? (
    isPending ? (
      <BarChartPlaceholder
        title="Requests by service"
        locale="en-US"
        report={report}
        series={series}
        height="compact"
      />
    ) : (
      <BarChart
        title="Requests by service"
        locale="en-US"
        report={report}
        categories={categories}
        series={series}
        mode="stacked"
        domain={[0, 50]}
        valueFormat={(value) => `${value} requests`}
        highlighted={highlightedId}
        height="compact"
      />
    )
  ) : undefined;

  const content = (
    <TableQueryFrame search filters isFiltered={isFiltered}>
      <PageSection title="Services" actions={controls.actions} summary={summary}>
        {isPending ? (
          <DataTablePlaceholder caption="Records" columns={reportColumns} />
        ) : (
          <QueriedDataTable
            query={{ mode: 'frame' }}
            rows={rows}
            columns={reportColumns}
            getRowId={(row) => row.id}
            caption="Reported requests"
            hideCaption
            onRowHighlightChange={setHighlightedId}
            empty="No reported requests."
          />
        )}
      </PageSection>
    </TableQueryFrame>
  );

  if (isPending) {
    return <AsyncRegion state="pending" label="Loading service requests" placeholder={content} />;
  }

  return (
    <AsyncRegion state="ready" label="Loading service requests" placeholder={content}>
      {content}
    </AsyncRegion>
  );
}

export const ShortReport: Story = { render: () => <RecordReport /> };
export const PendingReport: Story = { render: () => <RecordReport isPending /> };
export const TableOnly: Story = { render: () => <RecordReport hasSummary={false} /> };
