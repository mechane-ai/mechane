import type { Meta, StoryObj } from '@storybook/react-vite';
import { ResearchHistory } from '../../../recipes/research-history.tsx';

const meta = {
  title: 'Recipes/Research History',
  component: ResearchHistory,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ResearchHistory>;

export default meta;

const QUESTION_AT = Date.UTC(2026, 10, 20, 9);
const COMPARISON_AT = Date.UTC(2026, 10, 21, 10);
const DECISION_AT = Date.UTC(2026, 10, 21, 14);

export const Example: StoryObj<typeof meta> = {
  args: {
    lanes: [
      { id: 'coordination', label: 'Discussion', tone: 'series1' },
      { id: 'evidence', label: 'Evidence', tone: 'series2' },
    ],
    events: [
      {
        id: 'comparison-task',
        laneId: 'coordination',
        label: 'Check the opening change',
        start: QUESTION_AT,
        end: DECISION_AT,
        href: 'https://example.com/threads/opening-change',
        linkLabel: 'Open the comparison task',
      },
      {
        id: 'paired-results',
        laneId: 'evidence',
        label: 'Paired game results posted',
        start: COMPARISON_AT,
        href: 'https://example.com/comparisons/paired-game-results',
        linkLabel: 'Open the paired game results',
      },
      {
        id: 'decision-reply',
        laneId: 'coordination',
        label: 'Keep the incumbent',
        start: DECISION_AT,
        href: 'https://example.com/threads/opening-change#decision',
        linkLabel: 'Read the decision reply',
      },
    ],
    artifacts: [
      { id: 'incumbent', parentIds: [], label: 'Incumbent', kind: 'baseline' },
      { id: 'opening-change', parentIds: ['incumbent'], label: 'Opening change', kind: 'branch' },
    ],
  },
};
