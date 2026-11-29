import type { Meta, StoryObj } from '@storybook/react-vite';
import { Download, Maximize2 } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Button, IconButton, Stack, Text } from '../../core/src/index.ts';
import type { ControlDensity } from '../../core/src/index.ts';
import { PlaybackBar } from './playback-bar.tsx';
import { TimelineScrubber } from './timeline-scrubber.tsx';
import { ViewportFrame } from './viewport-frame.tsx';

function formatFrame(frame: number, total: number): string {
  return `Frame ${String(frame).padStart(3, '0')} / ${total}`;
}

function InteractivePlayback({
  density = 'standard',
  isDisabled = false,
  shouldIncludeStage = false,
  readoutPrefix,
  label,
}: {
  readonly density?: ControlDensity;
  readonly isDisabled?: boolean;
  readonly shouldIncludeStage?: boolean;
  readonly readoutPrefix?: string;
  readonly label?: string;
}): ReactNode {
  const totalFrames = 240;
  const [isPlaying, setIsPlaying] = useState(false);
  const [frame, setFrame] = useState(72);
  const [speed, setSpeed] = useState(1);

  const readoutText =
    readoutPrefix === undefined
      ? formatFrame(frame, totalFrames)
      : `${readoutPrefix} · ${formatFrame(frame, totalFrames)}`;

  const bar = (
    <PlaybackBar
      isPlaying={isPlaying}
      onPlayingChange={setIsPlaying}
      onStepBackward={() => setFrame((current) => Math.max(0, current - 1))}
      onStepForward={() => setFrame((current) => Math.min(totalFrames, current + 1))}
      speed={speed}
      onSpeedChange={setSpeed}
      readout={readoutText}
      density={density}
      isDisabled={isDisabled}
      {...(label !== undefined && { label })}
      actions={
        <>
          <Button variant="ghost" density={density} disabled={isDisabled}>
            <Download size={16} aria-hidden />
            Export
          </Button>
          <IconButton variant="ghost" density={density} aria-label="Toggle fullscreen" disabled={isDisabled}>
            <Maximize2 size={16} />
          </IconButton>
        </>
      }
    />
  );

  if (!shouldIncludeStage) {
    return bar;
  }

  return (
    <Stack isCompact>
      <ViewportFrame
        label="Playback stage preview"
        headerStart={<Text>Recorded sequence</Text>}
        headerEnd={
          <Text variant="mono" tone="muted">
            {speed}x
          </Text>
        }
      >
        <Stack isCompact>
          <Text variant="mono" tone="muted">
            {isPlaying ? 'Playing' : 'Paused'} · {formatFrame(frame, totalFrames)}
          </Text>
        </Stack>
      </ViewportFrame>
      <TimelineScrubber
        label="Sequence position"
        value={frame}
        min={0}
        max={totalFrames}
        step={1}
        isDisabled={isDisabled}
        formatValue={(current) => formatFrame(current, totalFrames)}
        onValueChange={setFrame}
        markers={[
          { id: 'm1', position: 48, tone: 'positive', label: 'Keyframe 48' },
          { id: 'm2', position: 156, tone: 'warning', label: 'Event at frame 156' },
        ]}
      />
      {bar}
    </Stack>
  );
}

const meta = {
  title: 'Content/Playback bar',
  component: PlaybackBar,
  parameters: {
    docs: {
      description: {
        component:
          'PlaybackBar composes play/pause, optional frame-stepping buttons, a playback speed selector, a tabular readout, and trailing actions into a wrapping transport bar. Compose it with ViewportFrame and TimelineScrubber for media or simulation playback surfaces. Applications own the playback timer, frame advancement, speed handling, and trailing actions.',
      },
    },
  },
} satisfies Meta<typeof PlaybackBar>;

export default meta;
type Story = StoryObj;

export const Standard: Story = { render: () => <InteractivePlayback /> };

export const Compact: Story = { render: () => <InteractivePlayback density="compact" /> };

function MinimalPlayback(): ReactNode {
  const [isPlaying, setIsPlaying] = useState(false);

  return <PlaybackBar isPlaying={isPlaying} onPlayingChange={setIsPlaying} readout="00:18 / 02:00" actions={false} />;
}

export const Minimal: Story = { render: () => <MinimalPlayback /> };

export const Disabled: Story = { render: () => <InteractivePlayback isDisabled /> };

export const ComposedPlayer: Story = {
  render: () => <InteractivePlayback shouldIncludeStage label="Recorded sequence playback controls" />,
};

export const Narrow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  render: () => <InteractivePlayback readoutPrefix="Episode 042 · Simulation run 2026-11-28T05:00:00Z" />,
};
