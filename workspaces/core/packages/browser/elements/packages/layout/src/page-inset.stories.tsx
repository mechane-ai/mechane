import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { expect } from 'storybook/test';
import { BarChart, BarChartPlaceholder } from '../../charts/src/cartesian/index.ts';
import { CollectionToolbar } from '../../collections/src/collection-controls.tsx';
import { DataTable, Metric, MetricGrid } from '../../collections/src/index.ts';
import { Button } from '../../core/src/index.ts';
import { SectionHeading } from '../../core/src/section-heading.tsx';
import { ButtonPlaceholder, FieldPlaceholder } from '../../feedback/src/control-placeholders.tsx';
import { Input } from '../../forms/src/index.ts';
import { colors, pageGeometry } from '../../foundations/src/tokens.stylex.ts';
import { PageInset } from './page-inset.tsx';
import { PageLayout, PageSection } from './page-layout.tsx';
import { ToolbarAction } from './page-toolbar.tsx';

const styles = stylex.create({
  comparison: { position: 'relative', minWidth: 0 },
  guides: {
    '::before': {
      content: '""',
      position: 'absolute',
      insetBlock: 0,
      insetInlineStart: pageGeometry.inset,
      width: 1,
      backgroundColor: colors.focus,
      opacity: 0.3,
      pointerEvents: 'none',
      zIndex: 1,
    },
  },
  field: { width: 192 },
});

const meta = {
  title: 'Layout/PageInset',
  component: PageInset,

  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'PageInset owns one inset and the rhythm between content sections inside an existing page. Related sections can stack without additional panels. Use the chart report prop for a self-contained report with one heading, summary and plot. Embedded charts use their ordinary frame within the containing region. Supply the same composition while loading. PageSection insets its optional summary and keeps its children full width. Pass summary content directly and omit it for a table-only section. Table cells own their inset within the containing task region. Use CollectionLayout for a primary collection filling available height, and ReadingColumn for a centered reading column. The application owns measures, populations, periods, formatting and read state.',
      },
    },
  },
} satisfies Meta<typeof PageInset>;

export default meta;
type Story = StoryObj;

export const ReportWithRecords: Story = {
  tags: ['interaction'],
  render: () => (
    <PageLayout
      title="Review activity"
      actions={<ToolbarAction icon={<Download size={16} aria-hidden />}>Export</ToolbarAction>}
    >
      <PageSection
        title="Review queue"
        summary={
          <MetricGrid layout="columns">
            <Metric label="reviewed records" value="42" />
            <Metric label="open requests" value="6" />
            <Metric label="median review time" value="8 min" />
          </MetricGrid>
        }
      >
        <DataTable
          query={{ mode: 'static', reason: 'Two synthetic review rows demonstrate PageSection alignment.' }}
          rowAction={{ href: (record) => `#reviews/${record.id}`, label: (record) => `Open ${record.title}` }}
          caption="Pending reviews"
          hideCaption
          rows={[
            { id: 'review-a', title: 'Release checklist', owner: 'Avery', waiting: '12 min' },
            { id: 'review-b', title: 'Documentation updates', owner: 'Morgan', waiting: '4 min' },
          ]}
          columns={[
            { id: 'title', label: 'Record', role: 'primary', cell: (record) => record.title },
            { id: 'owner', label: 'Owner', role: 'text', cell: (record) => record.owner },
            { id: 'waiting', label: 'Waiting', role: 'number', cell: (record) => record.waiting },
          ]}
          getRowId={(record) => record.id}
          empty="No pending reviews."
        />
      </PageSection>
    </PageLayout>
  ),
  play: async ({ canvas, canvasElement }) => {
    const viewport = canvasElement.querySelector('[data-page-viewport]');
    const band = canvas.getByRole('heading', { name: 'Review queue' }).parentElement;

    if (viewport === null || band === null) {
      throw new Error('The report needs a page viewport and section header.');
    }

    const { left, right } = viewport.getBoundingClientRect();
    const rows = canvas.getByRole('region', { name: 'Pending reviews' });

    for (const surface of [band, rows]) {
      const bounds = surface.getBoundingClientRect();

      await expect(bounds.left).toBeCloseTo(left, 0);
      await expect(bounds.right).toBeCloseTo(right, 0);
    }

    await expect(canvas.getByText('reviewed records').getBoundingClientRect().left).toBeGreaterThan(left);
  },
};

export const NarrowReport: Story = {
  ...ReportWithRecords,
  globals: { viewport: { value: 'narrow', isRotated: false } },
};

function ActivityReport({ isLoading = false }: { readonly isLoading?: boolean }) {
  const report = {
    summary: (
      <MetricGrid>
        {isLoading ? (
          <Metric label="Completed operations" variant="headline" isLoading hasDetail />
        ) : (
          <Metric label="Completed operations" value="480" variant="headline" detail="Nov 1–3 · UTC" />
        )}
      </MetricGrid>
    ),
  };

  return (
    <>
      <PageInset>
        <>
          {isLoading ? (
            <BarChartPlaceholder
              title="Daily completed operations"
              locale="en-US"
              report={report}
              height="compact"
              series={[
                { id: 'build', label: 'Build', tone: 'series1' },
                { id: 'publish', label: 'Publish', tone: 'series2' },
              ]}
            />
          ) : (
            <BarChart
              title="Daily completed operations"
              locale="en-US"
              report={report}
              height="compact"
              categories={[
                { id: 'day-1', label: 'November 1' },
                { id: 'day-2', label: 'November 2' },
                { id: 'day-3', label: 'November 3' },
              ]}
              series={[
                { id: 'build', label: 'Build', tone: 'series1', values: [100, 140, 120] },
                { id: 'publish', label: 'Publish', tone: 'series2', values: [20, 60, 40] },
              ]}
              mode="stacked"
              domain={[0, 200]}
              valueFormat={{}}
            />
          )}
        </>
      </PageInset>
      <DataTable
        query={{ mode: 'static', reason: 'Two synthetic operation categories summarize the chart breakdown.' }}
        rowAction={{
          mode: 'static',
          reason: 'Two-row summary breakdown illustrates chart-to-table alignment without drill-down.',
        }}
        caption="Completed operations by type"
        rows={[
          { id: 'build', label: 'Build', count: 360 },
          { id: 'publish', label: 'Publish', count: 120 },
        ]}
        columns={[
          { id: 'label', label: 'Type', role: 'primary', cell: (row) => row.label },
          { id: 'count', label: 'Completed', role: 'number', cell: (row) => row.count.toLocaleString() },
        ]}
        getRowId={(row) => row.id}
        empty="No completed operations."
      />
    </>
  );
}

export const ChartReport: Story = { render: () => <ActivityReport /> };
export const ChartReportLoading: Story = { render: () => <ActivityReport isLoading /> };

export const NarrowChartReport: Story = {
  ...ChartReport,
  globals: { viewport: { value: 'narrow', isRotated: false } },
};

function AlignmentReport({ isLoading = false }: { readonly isLoading?: boolean }) {
  const [hasGuides, setHasGuides] = useState(false);

  return (
    <div {...stylex.props(styles.comparison, hasGuides && styles.guides)}>
      <PageLayout
        title="Account activity"
        actions={
          <ToolbarAction aria-pressed={hasGuides} onClick={() => setHasGuides(!hasGuides)}>
            Alignment guides
          </ToolbarAction>
        }
      >
        <SectionHeading
          title="Reporting period"
          actions={
            isLoading ? (
              <FieldPlaceholder width={192} />
            ) : (
              <Input type="month" aria-label="Reporting month" defaultValue="2026-11" xstyle={styles.field} />
            )
          }
        />
        <CollectionToolbar
          label="Activity controls"
          actions={isLoading ? <ButtonPlaceholder width="6ch" /> : <Button>Export</Button>}
        >
          {isLoading ? (
            <FieldPlaceholder width={192} />
          ) : (
            <Input aria-label="Find activity" placeholder="Find activity" xstyle={styles.field} />
          )}
        </CollectionToolbar>
        <ActivityReport isLoading={isLoading} />
      </PageLayout>
    </div>
  );
}

export const Alignment: Story = { render: () => <AlignmentReport /> };
export const AlignmentLoading: Story = { render: () => <AlignmentReport isLoading /> };
