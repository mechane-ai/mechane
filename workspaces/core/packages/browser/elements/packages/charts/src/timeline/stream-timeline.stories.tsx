import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from '../../../core/src/index.ts';
import { StreamTimeline } from './stream-timeline.tsx';
import type { StreamTimelineProps, StreamTimelineRow } from './stream-timeline.tsx';
import type { StreamTimelinePosition } from './stream-track.tsx';

const day = 86_400_000;
const start = Date.UTC(2026, 9, 1);
const domain = [start, start + 30 * day] as const;
const topics = ['Search depth', 'Learning rate', 'Rollout length', 'Parallel evaluation'];

const rows: ReadonlyArray<StreamTimelineRow> = Array.from({ length: 240 }, (_, index) => {
  const id = `study-${index + 1}`;
  const href = `#${id}-source`;

  return {
    id,
    title: `${topics[index % topics.length]} study · cohort ${index + 1}`,
    href,
    marks: [
      { id: `${id}-plan`, label: 'Research plan', href: `${href}-plan`, start: start + day },
      {
        id: `${id}-trial`,
        label: 'Training trial',
        href: `${href}-trial`,
        start: start + day * 5,
        end: start + day * 20,
        tone: 'series2',
      },
      {
        id: `${id}-review`,
        label: 'Checkpoint review',
        href: `${href}-review`,
        start: start + day * 12,
        tone: 'series3',
      },
      { id: `${id}-note`, label: 'Checkpoint notes', href: `${href}-note`, start: start + day * 12, tone: 'series3' },
    ],
  };
});

const meta = {
  title: 'Charts/StreamTimeline',
  component: StreamTimeline,
  args: { rows, domain, timeZone: 'America/Los_Angeles', locale: 'en-US', label: 'Research streams' },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'A virtualized list of linked streams on one time axis. Supply records in reading order and give each source its own destination. Overlapping hit targets offer a list of sources.',
      },
    },
  },
} satisfies Meta<typeof StreamTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

function VisitSource(props: StreamTimelineProps) {
  const [href, setHref] = useState<string>();
  const [position, setPosition] = useState<StreamTimelinePosition>();

  if (href !== undefined) {
    return <Button onClick={() => setHref(undefined)}>Back from {href}</Button>;
  }

  return (
    <StreamTimeline
      {...props}
      restorePosition={position}
      onNavigate={(destination, nextPosition) => {
        setPosition(nextPosition);
        setHref(destination);
      }}
    />
  );
}

export const Continuous: Story = { render: (props) => <VisitSource {...props} /> };
export const Loading: Story = { args: { status: 'loading', rows: [] } };
export const Empty: Story = { args: { rows: [] } };
