import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Button, Stack, Status } from '../../core/src/index.ts';
import { Panel } from '../../core/src/surfaces.tsx';
import { EmptyState } from './feedback.tsx';

const meta = {
  title: 'Feedback/Read states',
  component: EmptyState,
  parameters: {
    docs: {
      description: {
        component:
          'EmptyState describes a successful read with no records or an initial failure with its local recovery action. The application owns the read state, permissions, message, and retry operation. Keep field validation beside its field with Field.Error or FormStatus. For a failed refresh with usable content, retain the content and report once through a resource-owned toast with Retry.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

export const EmptyCollection: Story = {
  render: () => (
    <Panel isPadded={false}>
      <EmptyState title="No saved views" action={<Button>Create a saved view</Button>}>
        Save a useful set of filters to return to it later.
      </EmptyState>
    </Panel>
  ),
};

export const TitleOnly: Story = { render: () => <EmptyState title="Nothing to review" /> };

export const LongContent: Story = {
  render: () => (
    <Stack>
      <EmptyState
        title="No records match workspace_platform_observability_archive_20261105"
        action={<Button>Clear the saved workspace and archive filters</Button>}
      >
        Change the current filters to include records from another workspace or a longer date range.
      </EmptyState>
      <EmptyState
        role="alert"
        title="Unable to load workspace_platform_observability_archive_20261105"
        action={<Button>Try again</Button>}
      >
        The initial read failed. Try again when the connection is available.
      </EmptyState>
    </Stack>
  ),
};

function InitialFailureExample() {
  const [hasFailed, setFailed] = useState(true);

  if (!hasFailed) {
    return (
      <Stack>
        <Status tone="positive" role="status">
          The synthetic read completed.
        </Status>
        <Button onClick={() => setFailed(true)}>Restore initial failure</Button>
      </Stack>
    );
  }

  return (
    <EmptyState
      role="alert"
      title="Unable to load records"
      action={<Button onClick={() => setFailed(false)}>Retry</Button>}
    >
      The records could not be loaded. Try the read again.
    </EmptyState>
  );
}

export const InitialFailure: Story = { render: () => <InitialFailureExample /> };
