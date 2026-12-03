import { MotionFigure, parseMotionClip } from '@mechane-ai/elements/kits/research';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { RecordedMotion } from '../../../recipes/recorded-motion.tsx';

const recording = {
  version: 1,
  title: 'Crossing the survey boundary',
  first: 100,
  last: 340,
  hz: 24,
  speed: 1,
  bounds: [0, 0, 20, 16],
  arms: [
    {
      label: 'Stationary',
      tracks: [{ id: 'a', label: 'Beacon A', points: [[100, 5, 8]], end: 340 }],
      regions: [{ label: 'Survey', bounds: [2, 4, 10, 12] }],
      metrics: [{ label: 'Inside', values: [[100, 1]] }],
    },
    {
      label: 'Moving',
      tracks: [
        {
          id: 'b',
          label: 'Beacon B',
          points: [
            [100, 5, 8],
            [200, 10, 8],
            [340, 17, 8],
          ],
          end: 340,
          notes: [[120, 'Travel to the survey endpoint', [17, 8]]],
        },
      ],
      regions: [{ label: 'Survey', bounds: [2, 4, 10, 12] }],
      metrics: [
        {
          label: 'Inside',
          values: [
            [100, 1],
            [201, 0],
          ],
        },
      ],
    },
  ],
  moments: [
    { id: 'edge', label: 'At boundary', tick: 200 },
    {
      id: 'exit',
      label: 'Outside',
      tick: 201,
      view: { selected: { arm: 1, id: 'b' }, zoom: 2, isFollowing: true },
      detail: 'Beacon B leaves the survey area.',
    },
  ],
};

const meta = {
  title: 'Recipes/Recorded Motion',
  component: RecordedMotion,
  tags: ['autodocs', 'manifest'],
  parameters: {
    docs: {
      description: {
        component:
          'Synthetic beacon tracks cross a survey boundary. Step from tick 200 to 201 to see the measured count change.',
      },
    },
  },
} satisfies Meta<typeof RecordedMotion>;

export default meta;
export const Example: StoryObj = { args: { recording } };
const clip = parseMotionClip(recording);

function Inspector() {
  const [tick, setTick] = useState(201);

  return <MotionFigure clip={clip} tick={tick} onTickChange={setTick} isInspecting />;
}

export const Inspect: StoryObj = { render: () => <Inspector /> };
