import { Text } from '@mechane-ai/elements';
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

const OPENING_DECISION_AT = Date.UTC(2026, 10, 20, 9);
const ENDGAME_DECISION_AT = Date.UTC(2026, 10, 21, 14);

function openStory(href: string): void {
  globalThis.location.assign(href);
}

export const Example: StoryObj<typeof meta> = {
  args: {
    title: 'Research decisions',
    lanes: [{ id: 'decisions', label: 'Policy lab' }],
    events: [
      {
        id: 'opening',
        laneId: 'decisions',
        label: 'Keep the incumbent opening',
        start: OPENING_DECISION_AT,
        href: './iframe.html?id=recipes-research-history--opening-thread&viewMode=story',
      },
      {
        id: 'endgame',
        laneId: 'decisions',
        label: 'Retest the endgame candidate',
        start: ENDGAME_DECISION_AT,
        href: './iframe.html?id=recipes-research-history--endgame-thread&viewMode=story',
      },
    ],
    openSource: openStory,
  },
};

export const OpeningThread: StoryObj = {
  render: () => (
    <PageLayout title="Opening comparison">
      <PageInset>
        <Text>Keep the incumbent opening. The candidate turned one win into a draw in the paired comparison.</Text>
      </PageInset>
    </PageLayout>
  ),
};

export const EndgameThread: StoryObj = {
  render: () => (
    <PageLayout title="Endgame comparison">
      <PageInset>
        <Text>Retest the candidate. Two series are still missing from the endgame comparison.</Text>
      </PageInset>
    </PageLayout>
  ),
};
