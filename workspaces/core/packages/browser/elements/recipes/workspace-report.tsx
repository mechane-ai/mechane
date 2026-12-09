import { ActionCallout, Button, RouteLink, Stack, Status } from '@mechane-ai/elements';
import { SmallMultiples } from '@mechane-ai/elements/charts/cartesian';
import { CollectionSection, Details, Metric, MetricGrid } from '@mechane-ai/elements/collections';
import type { DataTableColumn } from '@mechane-ai/elements/collections';
import type { FreshnessState } from '@mechane-ai/elements/feedback';
import { RecordPage, WorkspacePage } from '@mechane-ai/elements/layout';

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
  readonly freshness?: FreshnessState | undefined;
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
const defaultFreshness: FreshnessState = { state: 'live' };

/**
 * Build a workspace dashboard with charts, data tables, linked metrics, live Freshness, and a drill-down RecordPage
 * view with ActionCallout notices. The sidebar and workspace picker persist across destinations, and missing
 * observations stay unknown.
 */
export function WorkspaceReport({ days, selectedDay, dayHref, reportHref, freshness = defaultFreshness }: ReportProps) {
  if (selectedDay !== undefined) {
    const hasMissingTiming = selectedDay.queueSeconds === null || selectedDay.executionSeconds === null;

    return (
      <RecordPage.View
        backLabel="Deployment timings"
        backHref={reportHref}
        title={selectedDay.date}
        status={
          <Status tone={selectedDay.failed > 0 ? 'warning' : 'positive'}>
            {selectedDay.failed > 0 ? `${selectedDay.failed} failed` : 'All passed'}
          </Status>
        }
        freshness={freshness}
        description="Deployment timings · UTC"
        body={{
          kind: 'single',
          content: (
            <Stack>
              {hasMissingTiming && (
                <ActionCallout
                  tone="warning"
                  title="Timing samples missing"
                  description="Queue or execution timings were not recorded for this day."
                  action={
                    <Button variant="outline" density="compact" render={<RouteLink href={reportHref} />}>
                      All days
                    </Button>
                  }
                />
              )}
              <Details
                items={[
                  { label: 'Completed runs', value: selectedDay.runs },
                  { label: 'Failed runs', value: selectedDay.failed },
                  { label: 'Median queue', value: duration(selectedDay.queueSeconds) },
                  { label: 'Median execution', value: duration(selectedDay.executionSeconds) },
                ]}
              />
            </Stack>
          ),
        }}
      />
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
    <WorkspacePage
      title="Deployment timings"
      freshness={freshness}
      body={{
        kind: 'tabs',
        label: 'Deployment views',
        tabs: [
          {
            id: 'overview',
            label: 'Overview',
            content: {
              kind: 'summary-and-surface',
              summary: (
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
              ),
              surface: (
                <SmallMultiples
                  charts={charts}
                  timestampUnit="milliseconds"
                  timeFormat={(time) => formatDate.format(time)}
                  height="compact"
                  locale="en-US"
                />
              ),
            },
          },
          {
            id: 'timings',
            label: 'Daily timings',
            content: {
              kind: 'single',
              bleed: 'full',
              surface: (
                <CollectionSection
                  title="Daily timings"
                  read={{ status: 'ready', data: days }}
                  columns={columns}
                  getRowId={(day) => day.date}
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
              ),
            },
          },
        ],
      }}
    />
  );
}
