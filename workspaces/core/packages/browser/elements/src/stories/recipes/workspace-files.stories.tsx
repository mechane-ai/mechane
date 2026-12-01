import type { Meta, StoryObj } from '@storybook/react-vite';
import { WorkspaceGallery } from '../../../.storybook/fixtures/workspace-gallery.tsx';
import { WorkspaceFiles } from '../../../recipes/workspace-files.tsx';

const meta = {
  title: 'Recipes/Workspace Files',
  component: WorkspaceFiles,
  tags: ['autodocs', 'manifest'],
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof WorkspaceFiles>;

export default meta;

export const Example: StoryObj = { render: () => <WorkspaceGallery initial="files" /> };

export const EmptyFolder: StoryObj = { render: () => <WorkspaceGallery initial="files" fileExample="empty" /> };

export const AwaitingFirstRead: StoryObj = { render: () => <WorkspaceGallery initial="files" fileExample="pending" /> };

export const FailedRead: StoryObj = { render: () => <WorkspaceGallery initial="files" fileExample="failed" /> };
