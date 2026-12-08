import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { expect } from 'storybook/test';
import { Details } from '../../../collections/src/index.ts';
import { Stack, Text } from '../../../core/src/index.ts';
import { Panel } from '../../../core/src/surfaces.tsx';
import { createAgent } from '../../../foundations/src/agent/index.ts';
import type { PlotAxis } from '../plot/plot-layout.ts';
import { ScatterPlot } from './scatter-plot.tsx';
import type { ScatterPoint, ScatterRange } from './scatter-plot.tsx';

const meta = {
  title: 'Charts/Scatter plot',
  component: ScatterPlot,
  parameters: {
    docs: {
      description: {
        component:
          'ScatterPlot displays supplied coordinates without computing an embedding or interpreting distance. Applications declare each axis as a label with its unit, a format, an optional domain and a linear, log or symlog scale. Inspecting a point exposes its formatted axis readout while selected tracks the selection accepted by the application. Arrow keys move to the nearest point in their direction. Agents read every point with its exact values, inspect one, and select it when the plot supplies selection. Point selection and range selection are controlled independently. Drag an empty area with a mouse to select a rectangle; the two range sliders provide the same coordinate selection with keyboard and touch. Touch gestures on the plot scroll the page. The data disclosure preserves every supplied label and coordinate. Supply no more than 1,000 points. Invalid or out-of-domain coordinates produce an explicit error rather than a clamped mark. Windowing or sampling belongs to the application and must be described beside the plot.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const coordinate = { maximumFractionDigits: 2 } as const;

const projection = {
  x: { label: 'Projection 1 (unitless)', domain: [-3, 3], format: coordinate },
  y: { label: 'Projection 2 (unitless)', domain: [-3, 3], format: coordinate },
} as const satisfies Record<string, PlotAxis>;

const points: ReadonlyArray<ScatterPoint> = [
  { id: 'sample-river', label: 'River passage', x: -2.4, y: 1.8, tone: 'series1' },
  { id: 'sample-lake', label: 'Lake passage', x: -1.8, y: 1.3, tone: 'series1' },
  { id: 'sample-stream', label: 'Stream passage', x: -2.1, y: 2.4, tone: 'series1' },
  { id: 'sample-canal', label: 'Canal passage', x: -1.3, y: 2.1, tone: 'series1' },
  { id: 'sample-channel', label: 'Channel passage', x: -2.7, y: 0.9, tone: 'series1' },
  { id: 'sample-map', label: 'Map passage', x: 0.9, y: -1.3, tone: 'series2' },
  { id: 'sample-road', label: 'Road passage', x: 1.5, y: -1.8, tone: 'series2' },
  { id: 'sample-street', label: 'Street passage', x: 1.8, y: -0.9, tone: 'series2' },
  { id: 'sample-rail', label: 'Rail passage', x: 0.6, y: -2.4, tone: 'series2' },
  { id: 'sample-path', label: 'Path passage', x: 2.1, y: -2.1, tone: 'series2' },
  { id: 'sample-bridge', label: 'Bridge passage', x: 0, y: 0, tone: 'series3' },
  { id: 'sample-port', label: 'Port passage', x: -0.4, y: 0.7, tone: 'series3' },
];

function Embedding(): ReactNode {
  const [selected, setSelected] = useState<string | null>(null);
  const [range, setRange] = useState<ScatterRange | null>(null);

  const selectedPoint = points.find((point) => point.id === selected);

  const selectedCount =
    range === null
      ? 0
      : points.filter((point) => {
          const isInsideXRange = point.x >= range.x[0] && point.x <= range.x[1];
          const isInsideYRange = point.y >= range.y[0] && point.y <= range.y[1];

          return isInsideXRange && isInsideYRange;
        }).length;

  return (
    <Panel>
      <Stack>
        <ScatterPlot
          title="Embedding inspection"
          locale="en-US"
          description="Twelve synthetic samples with supplied projection coordinates. Colors identify source categories. This view does not estimate similarity or a causal relationship."
          points={points}
          x={projection.x}
          y={projection.y}
          selected={selected}
          onSelectedChange={setSelected}
          range={range}
          onRangeChange={setRange}
          rangeStep={{ x: 0.1, y: 0.1 }}
          emptyLabel="No projected points were supplied."
        />
        {selectedPoint !== undefined && (
          <Details aria-label="Selected point" items={[{ label: 'Passage', value: selectedPoint.label }]} />
        )}
        <Text tone="muted">
          {range === null
            ? 'No range is selected.'
            : `The application counted ${selectedCount} supplied points inside the selected range.`}
        </Text>
      </Stack>
    </Panel>
  );
}

export const SelectPointsAndRanges: Story = {
  tags: ['interaction'],
  render: () => <Embedding />,
  play: async ({ canvas, userEvent }) => {
    const plot = canvas.getByRole('group', { name: /Embedding inspection/ });

    plot.focus();

    const agent = createAgent();

    const chart = agent
      .snapshot()
      .find((entry) => entry.component === 'chart' && entry.label === 'Embedding inspection');

    if (chart === undefined) {
      throw new Error('The agent could not discover the rendered scatter plot.');
    }

    const matches = await agent.query({ within: chart.ref, text: 'Road passage' });
    const point = 'error' in matches ? undefined : matches[0]?.items?.[0];

    if (point === undefined) {
      throw new Error('The rendered road passage could not be discovered.');
    }

    const inspected = await agent.act({ steps: [{ ref: chart.ref, action: 'inspect', args: [point.value] }] });

    await expect(inspected.ok).toBe(true);
    await expect(agent.snapshot().find((entry) => entry.ref === chart.ref)?.['inspected']).toBe(point.value);
    await expect(plot).toHaveAccessibleDescription(point.label);
    await userEvent.keyboard('{Enter}');

    const detail = agent.snapshot().find((entry) => entry.label === 'Selected point · Passage');

    await expect(detail?.['value']).toBe('Road passage');
    await expect(canvas.getByRole('button', { name: /^Road passage,/ })).toHaveAttribute('aria-pressed', 'true');
  },
};

export const ReadOnly: Story = {
  render: () => (
    <Panel>
      <ScatterPlot
        title="Projected samples"
        locale="en-US"
        description="The complete twelve-record synthetic input, with no selection controls."
        points={points}
        x={projection.x}
        y={projection.y}
        emptyLabel="No projected points were supplied."
      />
    </Panel>
  ),
};

export const Empty: Story = {
  render: () => (
    <ScatterPlot
      title="Projected samples"
      locale="en-US"
      description="No records have been supplied."
      points={[]}
      x={projection.x}
      y={projection.y}
      emptyLabel="No projected points were supplied."
    />
  ),
};

export const OutOfDomain: Story = {
  render: () => (
    <ScatterPlot
      title="Invalid projection domain"
      locale="en-US"
      description="The supplied point falls outside the stated domain and is not moved to the edge."
      points={[{ id: 'outside', label: 'Outside the visible domain', x: 6, y: 0, tone: 'series1' }]}
      x={projection.x}
      y={projection.y}
      emptyLabel="No projected points were supplied."
    />
  ),
};

export const Narrow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => <Embedding />,
};

const sizes = [0.12, 0.35, 1.3, 2.7, 6.9, 13, 34, 70];

const models: ReadonlyArray<ScatterPoint> = sizes.map((billions, index) => ({
  id: `model-${index}`,
  label: `Model ${index + 1}`,
  x: billions * 1e9,
  y: 0.31 + 0.07 * Math.log10(billions * 10),
  tone: 'series1',
}));

export const LogAxis: Story = {
  render: () => (
    <Panel>
      <ScatterPlot
        title="Evaluation score by model size"
        locale="en-US"
        description="Eight synthetic checkpoints. Parameter counts span three orders of magnitude, so the x axis is a log scale."
        points={models}
        x={{ label: 'Parameters', scale: 'log', format: { notation: 'compact' } }}
        y={{ label: 'Accuracy', domain: [0, 0.6], format: { style: 'percent', maximumFractionDigits: 1 } }}
      />
    </Panel>
  ),
};

export const States: Story = {
  render: () => (
    <Stack>
      <ScatterPlot title="Loading projection" locale="en-US" status="loading" points={[]} {...projection} />
      <ScatterPlot
        title="Sampled projection"
        locale="en-US"
        description="A labelled sample of the synthetic projection."
        coverage={{ shown: points.length, total: 4800, unit: 'points' }}
        points={points}
        {...projection}
      />
    </Stack>
  ),
};
