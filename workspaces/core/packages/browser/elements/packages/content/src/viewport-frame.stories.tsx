import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { Maximize2 } from 'lucide-react';
import type { ReactNode } from 'react';
import { Badge, Button, IconButton, Stack, Text } from '../../core/src/index.ts';
import { colors, spacing } from '../../foundations/src/tokens.stylex.ts';
import { ViewportFrame } from './viewport-frame.tsx';

const styles = stylex.create({
  stageVisual: {
    display: 'grid',
    placeItems: 'center',
    width: '100%',
    height: '100%',
    backgroundColor: colors.canvas,
    color: colors.muted,
  },
  fillContainer: { width: '100%', height: 360, minHeight: 0 },
  placeholderBody: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: spacing.sm,
    textAlign: 'center',
    maxWidth: '40ch',
  },
  noticeText: { color: colors.warning },
});

function SyntheticStage({ caption }: { readonly caption: string }): ReactNode {
  return (
    <div {...stylex.props(styles.stageVisual)}>
      <Text variant="mono" tone="muted">
        {caption}
      </Text>
    </div>
  );
}

const meta = {
  title: 'Content/Viewport frame',
  component: ViewportFrame,
  parameters: {
    docs: {
      description: {
        component:
          'ViewportFrame wraps a canvas, iframe, or custom media stage with an optional header bar, inline notice strip, and pending or failed overlay. Its inset: 0 stage slot isolates embedded geometry so media cannot expand surrounding CSS Grid or flex tracks. Use MediaViewer for a standalone image or video element; use ViewportFrame when composing custom renderers, interactive canvases, or playback controls. Applications own loading state, retries, framing labels, and embedded surface security.',
      },
    },
  },
  args: {
    aspectRatio: '16/9',
    label: 'Synthetic canvas stage',
    state: 'ready',
    headerStart: (
      <>
        <Text>Simulation viewport</Text>
        <Badge tone="positive">Live</Badge>
      </>
    ),
    headerEnd: (
      <IconButton variant="ghost" density="compact" aria-label="Expand viewport">
        <Maximize2 size={16} />
      </IconButton>
    ),
    children: <SyntheticStage caption="1280 x 720 contained stage" />,
  },
} satisfies Meta<typeof ViewportFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};

export const WithNotice: Story = {
  args: {
    notice: (
      <Text variant="caption">
        <span {...stylex.props(styles.noticeText)}>
          Hardware acceleration unavailable; rendering in software fallback mode.
        </span>
      </Text>
    ),
  },
};

export const Pending: Story = {
  args: {
    state: 'pending',
    headerStart: (
      <>
        <Text>Simulation viewport</Text>
        <Badge tone="neutral">Connecting</Badge>
      </>
    ),
    placeholder: (
      <div {...stylex.props(styles.placeholderBody)}>
        <Text>Preparing stage surface…</Text>
        <Text variant="caption" tone="muted">
          The stage reserves its final aspect ratio while initialization completes.
        </Text>
      </div>
    ),
  },
};

const initializationSteps: ReadonlyArray<string> = [
  '1. Allocating GPU command queue and swapchain buffers for the target surface.',
  '2. Negotiating shared frame transport and verifying decoder capabilities.',
  '3. Loading scene assets, camera calibration profiles, and static geometry caches.',
  '4. Priming physics state snapshots and synchronizing initial simulation clocks.',
  '5. Compiling shader pipelines and validating offscreen render targets.',
  '6. Waiting for the first complete keyframe before exposing interactive controls.',
];

export const PendingOverflow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  args: {
    state: 'pending',
    label: 'Initialization diagnostics stage',
    headerStart: (
      <>
        <Text>Simulation viewport</Text>
        <Badge tone="neutral">Initializing</Badge>
      </>
    ),
    placeholder: (
      <div {...stylex.props(styles.placeholderBody)}>
        <Text>Preparing stage surface…</Text>
        {initializationSteps.map((stepText) => (
          <Text key={stepText} variant="caption" tone="muted">
            {stepText}
          </Text>
        ))}
      </div>
    ),
  },
};

export const Failed: Story = {
  args: {
    state: 'failed',
    headerStart: (
      <>
        <Text>Simulation viewport</Text>
        <Badge tone="negative">Unavailable</Badge>
      </>
    ),
    placeholder: (
      <div {...stylex.props(styles.placeholderBody)}>
        <Text>Could not initialize the stage.</Text>
        <Text variant="caption" tone="muted">
          The renderer exited before producing its first frame.
        </Text>
        <Button variant="outline">Retry</Button>
      </div>
    ),
  },
};

export const AspectRatios: Story = {
  render: () => (
    <Stack>
      <ViewportFrame aspectRatio="16/10" label="16:10 stage" headerStart={<Text>16 / 10 frame</Text>}>
        <SyntheticStage caption="aspectRatio=16/10" />
      </ViewportFrame>
      <ViewportFrame
        aspectRatio="4/3"
        label="4:3 stage"
        headerStart={<Text>4 / 3 frame</Text>}
        headerEnd={false}
        notice={false}
      >
        <SyntheticStage caption="aspectRatio=4/3" />
      </ViewportFrame>
      <div {...stylex.props(styles.fillContainer)}>
        <ViewportFrame aspectRatio="fill" label="Fill stage" headerStart={<Text>Fill parent height (360px)</Text>}>
          <SyntheticStage caption="aspectRatio=fill" />
        </ViewportFrame>
      </div>
    </Stack>
  ),
};

export const Narrow: Story = {
  globals: { viewport: { value: 'narrow', isRotated: false } },
  args: {
    headerStart: (
      <>
        <Text>Recorded viewport with a long descriptive header label that wraps cleanly</Text>
        <Badge tone="warning">Degraded</Badge>
      </>
    ),
    notice: 'Frame pacing dropped below target rate; playback continues with skipped intermediate frames.',
  },
};
