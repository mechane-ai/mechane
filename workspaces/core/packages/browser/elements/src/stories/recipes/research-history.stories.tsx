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
  readonly report?: readonly [startDay: number, endDay: number];
  readonly decisionDay: number;
  readonly decision: string;
};

const streams: ReadonlyArray<ResearchStream> = [
  { id: 'openings', title: 'Opening policy', report: [2, 6], decisionDay: 6, decision: 'Keep the incumbent opening' },
  {
    id: 'endgames',
    title: 'Endgame search depth',
    report: [3, 12],
    decisionDay: 18,
    decision: 'Retest the deeper search',
  },
  { id: 'mix', title: 'Opponent sampling', report: [9, 17], decisionDay: 22, decision: 'Include held-out opponents' },
  {
    id: 'credit',
    title: 'Delayed reward assignment',
    report: [1, 7],
    decisionDay: 11,
    decision: 'Compare longer traces',
  },
  { id: 'novelty', title: 'Novelty reward', report: [15, 23], decisionDay: 25, decision: 'Reduce the novelty weight' },
  { id: 'memory', title: 'Memory across rounds', decisionDay: 15, decision: 'Retain the recurrent baseline' },
  {
    id: 'seeds',
    title: 'Evaluation seed variance',
    report: [8, 13],
    decisionDay: 13,
    decision: 'Increase the paired sample',
  },
  {
    id: 'budget',
    title: 'Rollout budget',
    report: [11, 20],
    decisionDay: 26,
    decision: 'Freeze the comparison budget',
  },
  { id: 'replay', title: 'Replay sampling', decisionDay: 16, decision: 'Try uniform sampling' },
  {
    id: 'transfer',
    title: 'Transfer to unseen maps',
    report: [14, 20],
    decisionDay: 24,
    decision: 'Add a held-out map',
  },
  {
    id: 'handoffs',
    title: 'Cooperative handoffs',
    report: [5, 15],
    decisionDay: 19,
    decision: 'Record missed handoffs',
  },
  { id: 'length', title: 'Episode length', report: [18, 25], decisionDay: 28, decision: 'Keep the longer evaluation' },
];

function november(day: number): number {
  return Date.UTC(2026, 10, day);
}

function sourceHref(record: string): string {
  return `./iframe.html?id=recipes-research-history--source&viewMode=story&args=record:${record}`;
}

function streamRow({ id, title, report, decisionDay, decision }: ResearchStream): StreamTimelineRow {
  const reportId = `${id}-report`;
  const decisionId = `${id}-decision`;

  const marks: Array<StreamTimelineMark> = [];

  if (report !== undefined) {
    marks.push({
      id: reportId,
      label: 'Evaluation run',
      href: sourceHref(reportId),
      start: november(report[0]),
      end: november(report[1]),
    });
  }

  marks.push({ id: decisionId, label: decision, href: sourceHref(decisionId), start: november(decisionDay) });

  return { id, title, href: sourceHref(id), marks };
}

export const Example: StoryObj<typeof meta> = {
  args: {
    title: 'Research streams',
    rows: streams.map(streamRow),
    domain: [november(1), november(30)],
    locale: 'en-US',
    timeZone: 'UTC',
  },
};

function sourceRecord(record: string) {
  for (const stream of streams) {
    if (record === stream.id) {
      return { title: stream.title, body: `Decision on November ${stream.decisionDay}: ${stream.decision}.` };
    }

    if (record === `${stream.id}-report` && stream.report !== undefined) {
      return {
        title: `${stream.title} evaluation`,
        body: `The run started November ${stream.report[0]} and finished November ${stream.report[1]}, 2026.`,
      };
    }

    if (record === `${stream.id}-decision`) {
      return {
        title: stream.decision,
        body: `${stream.title} decision recorded November ${stream.decisionDay}, 2026.`,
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
