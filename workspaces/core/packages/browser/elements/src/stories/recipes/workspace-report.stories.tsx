import type { Meta, StoryObj } from '@storybook/react-vite';
import { WorkspaceGallery } from '../../../.storybook/fixtures/workspace-gallery.tsx';
import { WorkspaceReport } from '../../../recipes/workspace-report.tsx';

const meta = {
  title: 'Recipes/Workspace Report',
  component: WorkspaceReport,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof WorkspaceReport>;

export default meta;

export const Example: StoryObj = { render: () => <WorkspaceGallery initial="report" /> };
