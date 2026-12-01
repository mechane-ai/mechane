import type { Meta, StoryObj } from '@storybook/react-vite';
import { WorkspaceGallery } from '../../../.storybook/fixtures/workspace-gallery.tsx';
import { SessionTimeline } from '../../../recipes/session-timeline.tsx';

const meta = {
  title: 'Recipes/Session Timeline',
  component: SessionTimeline,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof SessionTimeline>;

export default meta;

export const Example: StoryObj = { render: () => <WorkspaceGallery initial="session" /> };
