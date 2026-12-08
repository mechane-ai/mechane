import type { Meta, StoryObj } from '@storybook/react-vite';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Details } from '../../../collections/src/index.ts';
import { Muted, Stack } from '../../../core/src/index.ts';
import { Panel } from '../../../core/src/surfaces.tsx';
import type { ChartReport } from '../chart-frame.tsx';
import { Waterfall } from './waterfall.tsx';
import type { WaterfallItem } from './waterfall.tsx';

const meta = {
  title: 'Charts/Waterfall',
  component: Waterfall,
  parameters: {
    docs: {
      description: {
        component:
          'Supported. Waterfall compares recorded intervals and points on one scale, with controlled selection and accessible textual timing. The application supplies stable IDs, labels, units, domain bounds, and explicit geometry. An interval needs both endpoints; a point records one known instant; unavailable means no drawable timing. Invalid or out-of-domain timing produces an error. Keep a missing endpoint unknown instead of substituting the current time. Use a table when ordering and values matter more than timing. The rows are one Tab stop: arrow keys, Home, End and typing a name move between rows, and Left and Right step through the cells of a row. Select a row with the pointer or Enter/Space to expose its full detail and exact timing. The optional `selectedRef` exposes the selected row so an owning Inspector can restore focus when returning from narrow detail. Selection alone never moves focus or scrolls.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const milliseconds = { style: 'unit', unit: 'millisecond', unitDisplay: 'short' } as const;

const intervals: ReadonlyArray<WaterfallItem> = [
  {
    id: 'prepare',
    label: 'Prepare inputs',
    detail: 'Read to ready',
    summary: '350 ms',
    tone: 'positive',
    geometry: { kind: 'interval', start: 0, end: 350 },
  },
  {
    id: 'assemble',
    label: 'Assemble output',
    detail: 'Started before preparation ended',
    summary: '630 ms',
    tone: 'positive',
    geometry: { kind: 'interval', start: 220, end: 850 },
  },
  {
    id: 'publish',
    label: 'Publish output',
    detail: 'Ready to recorded',
    summary: '200 ms',
    geometry: { kind: 'interval', start: 900, end: 1100 },
  },
];

const partialTiming: ReadonlyArray<WaterfallItem> = [
  ...intervals,
  {
    id: 'instant',
    label: 'Recorded event',
    detail: 'One known instant',
    summary: 'At 900 ms',
    geometry: { kind: 'point', at: 900, marker: 'filled' },
  },
  {
    id: 'waiting',
    label: 'Awaiting completion',
    detail: 'The endpoint is not recorded',
    summary: 'Pending',
    geometry: { kind: 'point', at: 1000, marker: 'hollow' },
  },
  {
    id: 'declined',
    label: 'Declined operation',
    detail: 'The operation did not start',
    summary: 'Declined',
    tone: 'negative',
    geometry: { kind: 'point', at: 1100, marker: 'diamond' },
  },
  {
    id: 'unknown',
    label: 'Unavailable timing',
    detail: 'No measured endpoints',
    summary: 'Unknown',
    geometry: { kind: 'unavailable' },
  },
];

function SelectableWaterfall({
  items,
  end = 1200,
  report,
}: {
  readonly items: ReadonlyArray<WaterfallItem>;
  readonly end?: number;
  readonly report?: ChartReport;
}): ReactNode {
  const detailsId = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((item) => item.id === selectedId);

  const chart = (
    <Waterfall
      items={items.map((item) => ({ ...item, controls: detailsId }))}
      start={0}
      end={end}
      title="Operation timing"
      report={report}
      locale="en-US"
      rowLabel="Operation"
      summaryLabel="Recorded result"
      emptyLabel="No timing records are available."
      selected={selectedId}
      onSelectedChange={setSelectedId}
      onClearSelection={() => setSelectedId(null)}
      offsetFormat={milliseconds}
    />
  );

  return (
    <Stack>
      {report === undefined ? <Panel isPadded={false}>{chart}</Panel> : chart}
      <div id={detailsId}>
        {selected === undefined ? (
          <Muted>Select an operation to inspect its recorded result.</Muted>
        ) : (
          <Details
            items={[
              { label: 'Operation', value: selected.label },
              { label: 'Measured boundaries', value: selected.detail },
              { label: 'Result', value: selected.summary },
            ]}
          />
        )}
      </div>
    </Stack>
  );
}

export const Recommended: Story = { render: () => <SelectableWaterfall items={intervals} /> };

const nestedIntervals: ReadonlyArray<WaterfallItem> = [
  {
    id: 'run',
    label: 'Agent run',
    detail: 'Coordinator turn',
    summary: '1,100 ms',
    tone: 'series1',
    geometry: { kind: 'interval', start: 0, end: 1100 },
  },
  {
    id: 'tool-call',
    parentId: 'run',
    label: 'Tool execution',
    detail: 'bash · posthog sql',
    summary: '520 ms',
    tone: 'series2',
    geometry: { kind: 'interval', start: 220, end: 740 },
  },
  {
    id: 'http-post',
    parentId: 'tool-call',
    label: 'External API request',
    detail: 'POST /api/v1/query -> 200',
    summary: '310 ms',
    tone: 'series3',
    geometry: { kind: 'interval', start: 300, end: 610 },
  },
  {
    id: 'judge',
    parentId: 'run',
    label: 'Verification pass',
    detail: '4/4 criteria passed',
    summary: '260 ms',
    tone: 'series5',
    geometry: { kind: 'interval', start: 820, end: 1080 },
  },
];

export const NestedHierarchy: Story = { render: () => <SelectableWaterfall items={nestedIntervals} /> };

export const Report: Story = {
  render: () => <SelectableWaterfall items={intervals} report={{ meta: '3 recorded intervals' }} />,
};

export const PointsAndUnavailableTiming: Story = { render: () => <SelectableWaterfall items={partialTiming} /> };

export const UnavailableTiming: Story = {
  render: () => (
    <SelectableWaterfall items={partialTiming.filter((item) => item.geometry.kind === 'unavailable')} end={0} />
  ),
};

export const Empty: Story = { render: () => <SelectableWaterfall items={[]} end={0} /> };

export const ZeroDuration: Story = {
  render: () => (
    <SelectableWaterfall
      items={[
        {
          id: 'same-instant',
          label: 'Recorded at the same instant',
          detail: 'Both endpoints are zero',
          summary: '0 ms',
          geometry: { kind: 'interval', start: 0, end: 0 },
        },
      ]}
      end={0}
    />
  ),
};

export const NarrowLongLabels: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => (
    <SelectableWaterfall
      items={[
        {
          id: 'long-operation',
          label: 'Prepare the complete collection of release references for review',
          detail: 'The full label and measured values remain available to keyboard and screen-reader users',
          summary: 'Awaiting a recorded endpoint',
          geometry: { kind: 'point', at: 650, marker: 'hollow' },
        },
        ...intervals,
      ]}
    />
  ),
};

export const InvalidTiming: Story = {
  render: () => (
    <Stack>
      <SelectableWaterfall
        items={[
          {
            id: 'reversed',
            label: 'Reversed interval',
            detail: 'The end precedes the start',
            summary: 'Invalid timing',
            geometry: { kind: 'interval', start: 350, end: 0 },
          },
        ]}
      />
      <SelectableWaterfall
        items={[
          {
            id: 'outside',
            label: 'Point outside the domain',
            detail: 'The event is later than the supplied domain',
            summary: 'Invalid timing',
            geometry: { kind: 'point', at: 1500, marker: 'filled' },
          },
        ]}
      />
    </Stack>
  ),
};
