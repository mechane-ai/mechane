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

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(whole / 60);
  const remainder = whole % 60;

  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function InteractiveScrubber({
  initialValue = 36,
  markers = sampleMarkers,
  isDisabled = false,
}: {
  readonly initialValue?: number;
  readonly markers?: ReadonlyArray<TimelineMarker>;
  readonly isDisabled?: boolean;
}): ReactNode {
  const [position, setPosition] = useState(initialValue);
  const [status, setStatus] = useState('Idle');

  return (
    <Stack isCompact>
      <TimelineScrubber
        label="Playback timeline"
        value={position}
        min={0}
        max={120}
        step={1}
        markers={markers}
        isDisabled={isDisabled}
        formatValue={formatSeconds}
        onValueChange={setPosition}
        onScrubStart={() => setStatus('Scrubbing')}
        onScrubEnd={() => setStatus('Idle')}
        onMarkerSelect={(marker) => setStatus(`Selected marker: ${marker.label}`)}
      />
      <Row shouldSpaceBetween>
        <Text variant="mono" tone="muted">
          {formatSeconds(position)} / {formatSeconds(120)}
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
