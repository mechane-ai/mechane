import { Text } from '@mechane-ai/elements';
import type { StreamTimelineMark, StreamTimelineRow } from '@mechane-ai/elements/charts/timeline';
import { PageInset, PageLayout } from '@mechane-ai/elements/layout';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { ResearchHistory } from '../../../recipes/research-history.tsx';

const meta = {
  title: 'Recipes/Research History',
  component: ResearchHistory,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ResearchHistory>;

export default meta;

type ResearchStream = {
  readonly id: string;
  readonly title: string;
  readonly report?: readonly [startMinute: number, endMinute: number];
  readonly decisionMinute: number;
  readonly decision: string;
};

const streams: ReadonlyArray<ResearchStream> = [
  {
    id: 'openings',
    title: 'Opening policy',
    report: [10, 30],
    decisionMinute: 30,
    decision: 'Keep the incumbent opening',
  },
  {
    id: 'endgames',
    title: 'Endgame search depth',
    report: [15, 60],
    decisionMinute: 90,
    decision: 'Retest the deeper search',
  },
  {
    id: 'mix',
    title: 'Opponent sampling',
    report: [45, 85],
    decisionMinute: 110,
    decision: 'Include held-out opponents',
  },
  {
    id: 'credit',
    title: 'Delayed reward assignment',
    report: [5, 35],
    decisionMinute: 55,
    decision: 'Compare longer traces',
  },
  {
    id: 'novelty',
    title: 'Novelty reward',
    report: [75, 115],
    decisionMinute: 125,
    decision: 'Reduce the novelty weight',
  },
  { id: 'memory', title: 'Memory across rounds', decisionMinute: 75, decision: 'Retain the recurrent baseline' },
  {
    id: 'seeds',
    title: 'Evaluation seed variance',
    report: [40, 65],
    decisionMinute: 65,
    decision: 'Increase the paired sample',
  },
  {
    id: 'budget',
    title: 'Rollout budget',
    report: [55, 100],
    decisionMinute: 130,
    decision: 'Freeze the comparison budget',
  },
  { id: 'replay', title: 'Replay sampling', decisionMinute: 80, decision: 'Try uniform sampling' },
  {
    id: 'transfer',
    title: 'Transfer to unseen maps',
    report: [70, 100],
    decisionMinute: 120,
    decision: 'Add a held-out map',
  },
  {
    id: 'handoffs',
    title: 'Cooperative handoffs',
    report: [25, 75],
    decisionMinute: 95,
    decision: 'Record missed handoffs',
  },
  {
    id: 'length',
    title: 'Episode length',
    report: [90, 125],
    decisionMinute: 140,
    decision: 'Keep the longer evaluation',
  },
];

function time(minute: number): number {
  return Date.UTC(2026, 10, 27, 17, minute);
}

const displayTime = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Los_Angeles',
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short',
});

function sourceHref(record: string): string {
  return `./iframe.html?id=recipes-research-history--source&viewMode=story&args=record:${record}`;
}

function streamRow({ id, title, report, decisionMinute, decision }: ResearchStream): StreamTimelineRow {
  const reportId = `${id}-report`;
  const decisionId = `${id}-decision`;

  const marks: Array<StreamTimelineMark> = [];

  if (report !== undefined) {
    marks.push({
      id: reportId,
      label: `${title} evaluation result`,
      startSource: { id: `${id}-launch`, label: `${title} launch`, href: sourceHref(`${id}-launch`) },
      href: sourceHref(reportId),
      start: time(report[0]),
      end: time(report[1]),
    });
  }

  marks.push({ id: decisionId, label: decision, href: sourceHref(decisionId), start: time(decisionMinute) });

  return { id, title, href: sourceHref(id), marks };
}

export const Example: StoryObj<typeof meta> = {
  args: {
    title: 'Research streams',
    rows: streams.map(streamRow),
    domain: [time(5), time(140)],
    locale: 'en-US',
    timeZone: 'America/Los_Angeles',
  },
};

function sourceRecord(record: string) {
  for (const stream of streams) {
    if (record === stream.id) {
      return { title: stream.title, body: `${displayTime.format(time(stream.decisionMinute))} · ${stream.decision}.` };
    }

    if (record === `${stream.id}-launch` && stream.report !== undefined) {
      return {
        title: `${stream.title} launch`,
        body: `Evaluation began at ${displayTime.format(time(stream.report[0]))}.`,
      };
    }

    if (record === `${stream.id}-report` && stream.report !== undefined) {
      return {
        title: `${stream.title} evaluation`,
        body: `The run launched at ${displayTime.format(time(stream.report[0]))} and finished at ${displayTime.format(time(stream.report[1]))}.`,
      };
    }

    if (record === `${stream.id}-decision`) {
      return {
        title: stream.decision,
        body: `${stream.title} decision recorded at ${displayTime.format(time(stream.decisionMinute))}.`,
      };
    }
  }

  return { title: 'Source unavailable', body: 'This example has no record for that link.' };
}

export const Source: StoryObj<{ record: string }> = {
  args: { record: 'openings-report' },
  render: ({ record }) => {
    const { title, body } = sourceRecord(record);

    return (
      <PageLayout title={title}>
        <PageInset>
          <Text>{body}</Text>
        </PageInset>
      </PageLayout>
    );
  },
};
