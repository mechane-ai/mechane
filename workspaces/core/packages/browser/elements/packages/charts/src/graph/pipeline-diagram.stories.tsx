import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Stack } from '../../../core/src/index.ts';
import { Panel } from '../../../core/src/surfaces.tsx';
import { PipelineDiagram, PipelineDiagramPlaceholder } from './pipeline-diagram.tsx';
import type { PipelineEdge, PipelineGroup, PipelineStage } from './pipeline-diagram.tsx';

const meta = {
  title: 'Charts/Pipeline diagram',
  component: PipelineDiagram,
  subcomponents: { PipelineDiagramPlaceholder },
  parameters: {
    docs: {
      description: {
        component:
          'PipelineDiagram arranges stages left-to-right by longest-path topological depth, wraps member stages in auto-bounded group boxes, and highlights the full upstream and downstream lineage of the hovered, focused, or selected stage. Stage cards keep their natural width and scroll horizontally inside narrow containers rather than overlapping. Linked stages render RouteLink anchors and report unmodified primary clicks through onNavigate while preserving modifier-click new-tab navigation.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const streamingGroups: ReadonlyArray<PipelineGroup> = [
  { id: 'ingest', label: 'Ingestion', subtitle: 'Edge collectors', tone: 'series1' },
  { id: 'process', label: 'Stream processing', subtitle: 'Stateful jobs', tone: 'series3' },
  { id: 'serve', label: 'Storage & serving', subtitle: 'Query layer', tone: 'series2' },
];

const streamingStages: ReadonlyArray<PipelineStage> = [
  {
    id: 'sdk-events',
    label: 'Client SDK events',
    subtitle: 'HTTP/2 collector',
    groupId: 'ingest',
    tone: 'series1',
    href: '#stage/sdk-events',
    metrics: [
      { value: '42.8k/s', label: 'in' },
      { value: '99.98%', label: 'ok', tone: 'positive' },
    ],
  },
  {
    id: 'cdc-orders',
    label: 'Orders CDC',
    subtitle: 'Postgres WAL',
    groupId: 'ingest',
    tone: 'series1',
    href: '#stage/cdc-orders',
    metrics: [
      { value: '3.1k/s', label: 'in' },
      { value: '18ms', label: 'lag' },
    ],
  },
  {
    id: 'dedupe',
    label: 'Deduplicate',
    subtitle: '5m sliding window',
    groupId: 'process',
    tone: 'series3',
    href: '#stage/dedupe',
    metrics: [
      { value: '1.4%', label: 'dropped', tone: 'neutral' },
      { value: '8ms', label: 'p99' },
    ],
  },
  {
    id: 'enrich',
    label: 'Enrich sessions',
    subtitle: 'Geo + account join',
    groupId: 'process',
    tone: 'series3',
    href: '#stage/enrich',
    metrics: [
      { value: '41.9k/s', label: 'out' },
      { value: '44ms', label: 'p99', tone: 'warning' },
    ],
  },
  {
    id: 'dead-letter',
    label: 'Dead-letter queue',
    subtitle: 'Schema mismatches',
    groupId: 'process',
    tone: 'negative',
    href: '#stage/dead-letter',
    metrics: [{ value: '12/m', label: 'errors', tone: 'negative' }],
  },
  {
    id: 'clickhouse',
    label: 'Analytics store',
    subtitle: 'ClickHouse cluster',
    groupId: 'serve',
    tone: 'series2',
    href: '#stage/clickhouse',
    metrics: [
      { value: '1.2s', label: 'freshness', tone: 'positive' },
      { value: '45.0k/s', label: 'writes' },
    ],
  },
  {
    id: 'feature-store',
    label: 'Feature store',
    subtitle: 'Online Redis',
    groupId: 'serve',
    tone: 'series2',
    href: '#stage/feature-store',
    metrics: [
      { value: '4ms', label: 'read p99', tone: 'positive' },
      { value: '98.6%', label: 'hit' },
    ],
  },
];

const streamingEdges: ReadonlyArray<PipelineEdge> = [
  { id: 'sdk-dedupe', sourceId: 'sdk-events', targetId: 'dedupe', label: 'raw events' },
  { id: 'dedupe-enrich', sourceId: 'dedupe', targetId: 'enrich', label: 'unique' },
  { id: 'cdc-enrich', sourceId: 'cdc-orders', targetId: 'enrich', label: 'order state' },
  { id: 'dedupe-dlq', sourceId: 'dedupe', targetId: 'dead-letter', label: 'invalid', isDashed: true, tone: 'negative' },
  { id: 'enrich-ch', sourceId: 'enrich', targetId: 'clickhouse', label: 'batch' },
  { id: 'enrich-fs', sourceId: 'enrich', targetId: 'feature-store', label: 'low-latency' },
  { id: 'cdc-ch', sourceId: 'cdc-orders', targetId: 'clickhouse', isDashed: true },
];

function StreamingPipelineView(): ReactNode {
  const [selected, setSelected] = useState<string | null>('enrich');
  const [lastNavigated, setLastNavigated] = useState<string | null>(null);

  return (
    <Panel>
      <PipelineDiagram
        locale="en-US"
        title="Streaming telemetry pipeline"
        description={
          lastNavigated === null
            ? 'Synthetic multi-group pipeline. Hover, focus, or click a stage to inspect its upstream sources and downstream blast radius.'
            : `Synthetic multi-group pipeline. Last navigated stage: ${lastNavigated}.`
        }
        source="Synthetic streaming topology"
        stages={streamingStages}
        edges={streamingEdges}
        groups={streamingGroups}
        selected={selected}
        onSelectedChange={(id) => setSelected(id)}
        onNavigate={(stage) => {
          setSelected(stage.id);
          setLastNavigated(stage.label);
        }}
      />
    </Panel>
  );
}

export const StreamingDataPipeline: Story = { render: () => <StreamingPipelineView /> };

const retryStages: ReadonlyArray<PipelineStage> = [
  { id: 'submit', label: 'Submit job', subtitle: 'API ingress', column: 0, tone: 'series1' },
  {
    id: 'validate',
    label: 'Validate payload',
    subtitle: 'Schema & policy',
    column: 1,
    tone: 'series3',
    metrics: [{ value: '99.2%', label: 'pass', tone: 'positive' }],
  },
  {
    id: 'execute',
    label: 'Execute worker',
    subtitle: 'Isolated sandbox',
    column: 2,
    tone: 'series4',
    metrics: [{ value: '1.8s', label: 'median' }],
  },
  { id: 'publish', label: 'Publish result', subtitle: 'Webhook delivery', column: 3, tone: 'positive' },
];

const retryEdges: ReadonlyArray<PipelineEdge> = [
  { id: 'submit-validate', sourceId: 'submit', targetId: 'validate' },
  { id: 'validate-execute', sourceId: 'validate', targetId: 'execute' },
  {
    id: 'execute-validate',
    sourceId: 'execute',
    targetId: 'validate',
    label: 'retry',
    isDashed: true,
    tone: 'series4',
  },
  { id: 'execute-publish', sourceId: 'execute', targetId: 'publish' },
];

export const CyclicRetryAndColumns: Story = {
  render: () => (
    <Panel>
      <PipelineDiagram
        locale="en-US"
        title="Job execution with retry loop"
        description="Synthetic workflow showing explicit column pins and a dashed cyclic retry path."
        stages={retryStages}
        edges={retryEdges}
      />
    </Panel>
  ),
};

export const States: Story = {
  render: () => (
    <Stack>
      <Panel>
        <PipelineDiagramPlaceholder
          title="Streaming telemetry pipeline"
          description="Reserves the frame height with neutral skeleton stage cards while topology loads."
          height="regular"
          columns={3}
        />
      </Panel>
      <Panel>
        <PipelineDiagram
          locale="en-US"
          title="Loading status"
          description="Built-in FigureLoading state when status is loading."
          status="loading"
          stages={[]}
          edges={[]}
        />
      </Panel>
      <Panel>
        <PipelineDiagram
          locale="en-US"
          title="Empty pipeline"
          description="No stages have been registered yet."
          stages={[]}
          edges={[]}
          emptyLabel="No pipeline stages are configured."
        />
      </Panel>
      <Panel>
        <PipelineDiagram
          locale="en-US"
          title="Invalid edge target"
          description="Edges referencing unknown stages fail explicitly rather than drawing a partial graph."
          stages={[{ id: 'ingest', label: 'Ingest' }]}
          edges={[{ id: 'broken', sourceId: 'ingest', targetId: 'missing' }]}
        />
      </Panel>
    </Stack>
  ),
};

export const Narrow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => <StreamingPipelineView />,
};
