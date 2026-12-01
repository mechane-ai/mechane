import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Stack } from '../../../core/src/index.ts';
import { ChartLink } from '../chart-link.tsx';
import type { NumericDomain } from '../plot/scale.ts';
import type { TraceCategory, TraceLane, TraceLink, TraceSpan } from './trace-timeline-layout.ts';
import { TraceTimeline } from './trace-timeline.tsx';
import { Waterfall } from './waterfall.tsx';

const meta = {
  title: 'Charts/TraceTimeline',
  component: TraceTimeline,
  parameters: {
    docs: {
      description: {
        component:
          'Supported. TraceTimeline draws APM-style execution spans as color-coded duration bars across horizontal swimlanes on a relative time axis. It includes a brushable minimap scrubber, wheel and drag zoom/pan, category filter pills, causal related-span highlighting, ChartLink synchronization, and a contextual selection bar for click-through actions.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const seconds = { style: 'unit', unit: 'second', unitDisplay: 'short', maximumFractionDigits: 2 } as const;

const lanes: ReadonlyArray<TraceLane> = [
  { id: 'coordinator', label: 'Coordinator', tone: 'series1' },
  { id: 'worker', label: 'Worker 1', tone: 'series4' },
  { id: 'nexus', label: 'Mock Nexus', tone: 'series3' },
  { id: 'judge', label: 'Blind Judge', tone: 'series5' },
];

const categories: ReadonlyArray<TraceCategory> = [
  { id: 'model', label: 'Model', tone: 'series1' },
  { id: 'tool', label: 'Tool', tone: 'series2' },
  { id: 'http', label: 'External API', tone: 'series3' },
  { id: 'worker', label: 'Worker', tone: 'series4' },
  { id: 'judge', label: 'Judge', tone: 'series5' },
];

const sampleSpans: ReadonlyArray<TraceSpan> = [
  {
    id: 'coord-llm-1',
    laneId: 'coordinator',
    label: 'Model turn 1',
    detail: '17.1k cached + 420 output tokens',
    start: 0.05,
    end: 2.8,
    category: 'model',
    badge: '2.75s',
  },
  {
    id: 'coord-react',
    laneId: 'coordinator',
    label: 'bash · slack react',
    detail: 'nexus slack react :bar_chart:',
    start: 2.9,
    end: 5.9,
    category: 'tool',
    relatedIds: ['nexus-1'],
  },
  {
    id: 'nexus-1',
    laneId: 'nexus',
    parentId: 'coord-react',
    label: 'api.reactions.add',
    detail: 'POST /api/v1/actions -> 200',
    start: 5.4,
    end: 5.75,
    category: 'http',
    badge: '200',
  },
  {
    id: 'worker-run',
    laneId: 'worker',
    label: 'Worker thread active',
    detail: 'sthr_016RdEf',
    start: 6.2,
    end: 14.8,
    category: 'worker',
    relatedIds: ['coord-llm-1'],
  },
  {
    id: 'worker-sql',
    laneId: 'worker',
    parentId: 'worker-run',
    label: 'bash · posthog sql',
    detail: 'execute-sql unique users',
    start: 8.1,
    end: 9.4,
    category: 'tool',
    relatedIds: ['nexus-2'],
  },
  {
    id: 'nexus-2',
    laneId: 'nexus',
    parentId: 'worker-sql',
    label: 'mcp.execute-sql',
    detail: 'POST /api/v1/connections/... -> 200',
    start: 8.5,
    end: 8.95,
    category: 'http',
    badge: '200',
  },
  {
    id: 'judge-run',
    laneId: 'judge',
    label: 'Blind judge verdict',
    detail: '4/4 criteria passed',
    start: 16,
    end: 21.4,
    category: 'judge',
    badge: 'PASS',
    relatedIds: ['nexus-1', 'nexus-2'],
  },
];

const sampleLinks: ReadonlyArray<TraceLink> = [
  {
    id: 'coord-to-worker',
    fromSpanId: 'coord-react',
    toSpanId: 'worker-run',
    label: 'Coordinator -> Worker 1 handoff',
    tone: 'positive',
  },
  {
    id: 'worker-to-judge',
    fromSpanId: 'worker-run',
    toSpanId: 'judge-run',
    label: 'Worker 1 -> Blind Judge verification',
    tone: 'series5',
  },
];

function SyncedTraceDemo(): ReactNode {
  const domain: NumericDomain = [0, 22];
  const [visibleRange, setVisibleRange] = useState<NumericDomain>(domain);
  const [selectedId, setSelectedId] = useState<string | null>('coord-react');

  return (
    <ChartLink>
      <Stack>
        <TraceTimeline
          title="Multi-thread execution trace"
          locale="en-US"
          lanes={lanes}
          spans={sampleSpans}
          links={sampleLinks}
          categories={categories}
          domain={domain}
          visibleRange={visibleRange}
          onVisibleRangeChange={setVisibleRange}
          offsetFormat={seconds}
          selected={selectedId}
          onSelectedChange={(id) => setSelectedId(id)}
          onClearSelection={() => setSelectedId(null)}
          spanActions={(span) => [
            { id: 'inspect', label: `Inspect ${span.label}`, onSelect: () => setSelectedId(span.id) },
          ]}
        />
        <Waterfall
          title="Synced uniform-row waterfall"
          locale="en-US"
          density="compact"
          start={domain[0]}
          end={domain[1]}
          visibleRange={visibleRange}
          rowLabel="Span"
          summaryLabel="Duration"
          offsetFormat={seconds}
          selected={selectedId}
          onSelectedChange={(id) => setSelectedId(id)}
          onClearSelection={() => setSelectedId(null)}
          items={sampleSpans.map((span) => ({
            id: span.id,
            parentId: span.parentId,
            label: span.label,
            detail: span.detail ?? '',
            summary: `${(span.end - span.start).toFixed(2)}s`,
            tone: categories.find((category) => category.id === span.category)?.tone ?? 'neutral',
            geometry: { kind: 'interval', start: span.start, end: span.end },
          }))}
        />
      </Stack>
    </ChartLink>
  );
}

export const Recommended: Story = { render: () => <SyncedTraceDemo /> };

export const Empty: Story = {
  render: () => (
    <TraceTimeline
      title="Empty trace"
      locale="en-US"
      lanes={lanes}
      spans={[]}
      domain={[0, 10]}
      offsetFormat={seconds}
    />
  ),
};
