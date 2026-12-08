import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import { spacing } from '../../../packages/foundations/src/tokens.stylex.ts';
import { ExplorableEssay } from '../../../recipes/explorable-essay.tsx';

const styles = stylex.create({
  page: {
    boxSizing: 'border-box',
    maxWidth: 1200,
    marginInline: 'auto',
    paddingBlock: spacing.xxl,
    paddingInline: spacing.lg,
  },
});

const meta = {
  title: 'Recipes/Explorable Essay',
  component: ExplorableEssay,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story) => (
      <main {...stylex.props(styles.page)}>
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof ExplorableEssay>;

export default meta;

export const Example: StoryObj<typeof meta> = {
  args: {
    title: 'Why a bigger batch is quieter',
    summary:
      'The gradient of a batch is an average. See how its noise falls as the batch grows, with synthetic numbers.',
  },
};
