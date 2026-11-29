import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Row, Stack, Text } from '../../core/src/index.ts';
import { TimelineScrubber } from './timeline-scrubber.tsx';
import type { TimelineMarker } from './timeline-scrubber.tsx';

const sampleMarkers: ReadonlyArray<TimelineMarker> = [
  { id: 'start-checkpoint', position: 15, tone: 'neutral', label: 'Checkpoint at 0:15' },
  { id: 'milestone', position: 42, tone: 'positive', label: 'Target reached at 0:42' },
  { id: 'latency-spike', position: 68, tone: 'warning', label: 'Latency warning at 1:08' },
  { id: 'fault', position: 84, tone: 'negative', label: 'Fault recorded at 1:24' },
  { id: 'recovery', position: 96, tone: 'accent', label: 'Recovery point at 1:36' },
];

const nonGridMarkers: ReadonlyArray<TimelineMarker> = [
  { id: 'grid-start', position: 3, tone: 'neutral', label: 'Burst start at 3.0s' },
  { id: 'adjacent-peak', position: 3.4, tone: 'warning', label: 'Adjacent peak at 3.4s' },
  { id: 'settle', position: 6, tone: 'positive', label: 'Settled at 6.0s' },
  { id: 'tail-end', position: 10, tone: 'accent', label: 'Non-grid end at 10.0s' },
];

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const remainder = whole % 60;

  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function InteractiveScrubber({
  initialValue = 36,
  min = 0,
  max = 120,
  step = 1,
  markers = sampleMarkers,
  isDisabled = false,
  formatValue = formatSeconds,
}: {
  readonly initialValue?: number;
  readonly min?: number;
  readonly max?: number;
  readonly step?: number;
  readonly markers?: ReadonlyArray<TimelineMarker>;
  readonly isDisabled?: boolean;
  readonly formatValue?: (value: number) => string;
}): ReactNode {
  const [position, setPosition] = useState(initialValue);
  const [status, setStatus] = useState('Idle');

  return (
    <Stack isCompact>
      <TimelineScrubber
        label="Playback timeline"
        value={position}
        min={min}
        max={max}
        step={step}
        markers={markers}
        isDisabled={isDisabled}
        formatValue={formatValue}
        onValueChange={setPosition}
        onScrubStart={() => setStatus('Scrubbing')}
        onScrubEnd={() => setStatus('Idle')}
        onMarkerSelect={(marker) => setStatus(`Selected marker: ${marker.label}`)}
      />
      <Row shouldSpaceBetween>
        <Text variant="mono" tone="muted">
          {formatValue(position)} / {formatValue(max)}
        </Text>
        <Text variant="caption" tone="muted">
          {status}
        </Text>
      </Row>
    </Stack>
  );
}

const meta = {
  title: 'Content/Timeline scrubber',
  component: TimelineScrubber,
  parameters: {
    docs: {
      description: {
        component:
          'TimelineScrubber renders a keyboard- and pointer-operable playback progress track with optional clickable event markers. Use Slider from forms for general numeric form inputs; choose TimelineScrubber when scrubbing media or simulation playback with scrub lifecycle hooks and event markers. Applications own the current position, playback clock, marker definitions, and value formatting.',
      },
    },
  },
} satisfies Meta<typeof TimelineScrubber>;

export default meta;
type Story = StoryObj;

export const WithMarkers: Story = { render: () => <InteractiveScrubber /> };

export const PlainTrack: Story = { render: () => <InteractiveScrubber initialValue={60} markers={[]} /> };

export const Disabled: Story = { render: () => <InteractiveScrubber initialValue={48} isDisabled /> };

export const Narrow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => <InteractiveScrubber initialValue={68} />,
};

export const NonGridAndAdjacentMarkers: Story = {
  render: () => (
    <InteractiveScrubber
      initialValue={3}
      min={0}
      max={10}
      step={3}
      markers={nonGridMarkers}
      formatValue={(value) => `${value.toFixed(1)}s`}
    />
  ),
};
