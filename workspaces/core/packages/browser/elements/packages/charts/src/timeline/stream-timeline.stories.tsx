import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button } from '../../../core/src/index.ts';
import { StreamTimeline } from './stream-timeline.tsx';
import type { StreamTimelineProps, StreamTimelineRow } from './stream-timeline.tsx';
import type { StreamTimelinePosition } from './stream-track.tsx';

const minute = 60_000;
const day = 24 * 60 * minute;
const noon = Date.UTC(2026, 11, 3, 20);

function at(minutes: number): number {
  return noon + minutes * minute;
}

function run(id: string, title: string, [start, end]: readonly [number, number]): StreamTimelineRow {
  const href = `#${id}`;

  return {
    id,
    title,
    href,
    marks: [
      {
        id: `${id}-result`,
        label: `${title} result`,
        href: `${href}-result`,
        start,
        end,
        startSource: { id: `${id}-launch`, label: `${title} launch`, href },
      },
    ],
  };
}

function report(id: string, title: string, start: number): StreamTimelineRow {
  const href = `#${id}`;

  return { id, title, href, marks: [{ id: `${id}-report`, label: title, href, start }] };
}

const workerCover = run('worker-cover', 'Worker cover', [at(19), at(81)]);

const afternoon = [
  run('hosted-panel', 'Hosted panel', [at(0), at(48)]),
  workerCover,
  run('captains', 'Sol captains', [at(43), at(77)]),
  run('short-run', 'Five-minute timing experiment', [at(72), at(77)]),
  report('lineup', 'Keep the mixed lineup', at(99)),
];

const series = ['Search depth', 'Learning rate', 'Rollout length', 'Parallel evaluation'];

const reports = Array.from({ length: 180 }, (_, index) =>
  report(`study-${index}`, `${series[index % series.length]} · cohort ${index + 1}`, at(99 - index)),
);

const overlapping = {
  ...report('partners', 'Transfer to unseen partners', at(23)),
  marks: [
    { id: 'narrow', label: 'Retain the narrow partner split', href: '#narrow', start: at(23) },
    { id: 'repeat', label: 'Repeat on held-out partner assignments', href: '#repeat', start: at(23) },
  ],
} satisfies StreamTimelineRow;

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

const meta = {
  title: 'Charts/StreamTimeline',
  component: StreamTimeline,
  render: (props) => <VisitSource {...props} />,
  args: {
    rows: afternoon,
    domain: [at(0), at(99)],
    timeZone: 'America/Los_Angeles',
    locale: 'en-US',
    label: 'Research streams',
  },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Read a stream at the time it was observed. Pan through history, zoom to inspect short intervals, and follow a milestone, result or launch to its source.',
      },
    },
  },
} satisfies Meta<typeof StreamTimeline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const AfternoonRuns: Story = {};
export const IndependentReports: Story = { args: { rows: reports, domain: [at(-80), at(99)] } };
export const CoincidentSources: Story = { args: { rows: [workerCover, overlapping], domain: [at(19), at(81)] } };

const latePosition: StreamTimelinePosition = { rowId: overlapping.id, id: 'repeat', scrollTop: 0 };

function LateSource(props: StreamTimelineProps) {
  const [isLoaded, setLoaded] = useState(false);

  return (
    <>
      <Button onClick={() => setLoaded(true)} disabled={isLoaded}>
        Load earlier reports
      </Button>
      <StreamTimeline
        {...props}
        rows={[isLoaded ? overlapping : { ...overlapping, marks: [] }]}
        restorePosition={latePosition}
      />
    </>
  );
}

export const RestoringLateSource: Story = { render: (props) => <LateSource {...props} /> };

export const EarlierBaseline: Story = {
  args: {
    rows: [...afternoon, report('baseline', 'Record the baseline before the tournament', noon - 35 * day)],
    domain: [noon - 35 * day, at(99)],
  },
};

export const Loading: Story = { args: { status: 'loading', rows: [] } };
export const Empty: Story = { args: { rows: [] } };
