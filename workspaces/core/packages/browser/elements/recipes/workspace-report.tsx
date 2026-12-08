import { SmallMultiples } from '@mechane-ai/elements/charts/cartesian';
import { DataTable, Details, Metric, MetricGrid } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import { PageLayout, PageSection, ReadingColumn, RecordPage } from '@mechane-ai/elements/layout';

export type ReportDay = {
  readonly date: string;
  readonly runs: number;
  readonly failed: number;
  readonly queueSeconds: number | null;
  readonly executionSeconds: number | null;
};

type ReportProps = {
  readonly days: ReadonlyArray<ReportDay>;
  readonly selectedDay?: ReportDay;
  readonly dayHref: (day: ReportDay) => string;
  readonly reportHref: string;
};

function duration(value: number | null): string {
  return value === null ? 'Not measured' : `${value} s`;
}

const columns = [
  { id: 'date', label: 'Day (UTC)', role: 'primary', cell: (day) => day.date },
  { id: 'runs', label: 'Runs', role: 'number', cell: (day) => day.runs },
  { id: 'failed', label: 'Failed', role: 'number', cell: (day) => day.failed },
  { id: 'queue', label: 'Median queue', role: 'number', cell: (day) => duration(day.queueSeconds) },
  { id: 'execution', label: 'Median execution', role: 'number', cell: (day) => duration(day.executionSeconds) },
] satisfies ReadonlyArray<DataTableColumn<ReportDay>>;

const measures = [
  { id: 'queueSeconds', title: 'Time in queue', tone: 'series1' },
  { id: 'executionSeconds', title: 'Execution time', tone: 'series2' },
] as const;

const seconds = { style: 'unit', unit: 'second', maximumFractionDigits: 1 } as const;
const formatDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

/**
 * Build a workspace dashboard with linked charts, metrics and a drill-down table. The sidebar and workspace picker
 * persist across destinations, and missing observations stay unknown.
 */
export function WorkspaceReport({ days, selectedDay, dayHref, reportHref }: ReportProps) {
  if (selectedDay !== undefined) {
    return (
      <RecordPage.Layout backLabel="Deployment timings" backHref={reportHref}>
        <ReadingColumn>
          <RecordPage.Body>
            <RecordPage.Content>
              <RecordPage.Header title={selectedDay.date} description="Deployment timings · UTC" />
              <Details
                items={[
                  { label: 'Completed runs', value: selectedDay.runs },
                  { label: 'Failed runs', value: selectedDay.failed },
                  { label: 'Median queue', value: duration(selectedDay.queueSeconds) },
                  { label: 'Median execution', value: duration(selectedDay.executionSeconds) },
                ]}
              />
            </RecordPage.Content>
          </RecordPage.Body>
        </ReadingColumn>
      </RecordPage.Layout>
    );
  }

  const charts = measures.map(({ id, title, tone }) => ({
    id,
    title,
    valueFormat: seconds,
    series: [
      {
        id,
        label: 'Median',
        tone,
        points: days.map((day) => ({ timestamp: Date.parse(`${day.date}T00:00:00Z`), value: day[id] })),
      },
    ],
  }));

  return (
    <PageLayout title="Deployment timings">
      <PageSection
        title="Run history"
        summary={
          <MetricGrid layout="columns">
            <Metric
              label="Completed runs"
              value={days.reduce((sum, day) => sum + day.runs, 0).toLocaleString('en-US')}
            />
            <Metric
              label="Failed runs"
              value={days.reduce((sum, day) => sum + day.failed, 0).toLocaleString('en-US')}
            />
          </MetricGrid>
        }
      >
        <SmallMultiples
          charts={charts}
          timestampUnit="milliseconds"
          timeFormat={(time) => formatDate.format(time)}
          height="compact"
          locale="en-US"
        />
      </PageSection>
      <PageSection title="Daily timings">
        <DataTable
          rows={days}
          columns={columns}
          getRowId={(day) => day.date}
          caption="Daily timings"
          hideCaption
          query={{
            mode: 'local',
            search: (day) => day.date,
            filters: [
              {
                id: 'timing',
                label: 'Timing samples',
                value: (day) => (day.queueSeconds === null ? 'Missing' : 'Measured'),
              },
            ],
          }}
          empty="No deployments in this workspace."
          filteredEmpty="No days match this search."
          rowAction={{ href: dayHref, label: (day) => `Open timings for ${day.date}` }}
        />
      </PageSection>
    </PageLayout>
  );
}
