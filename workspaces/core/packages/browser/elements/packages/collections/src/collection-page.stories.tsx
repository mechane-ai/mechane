import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { expect } from 'storybook/test';
import { Button, Muted, Row, Stack, Subheading } from '../../core/src/index.ts';
import { PageInset } from '../../layout/src/index.ts';
import { CollectionPage } from './collection-page.tsx';

const meta = {
  title: 'Collections/Collection Page',
  component: CollectionPage,
  parameters: { layout: 'fullscreen' },
} satisfies Meta;

export default meta;

const records = [
  { id: 'calibration', name: 'Calibration', status: 'Active' },
  { id: 'replication', name: 'Replication', status: 'Complete' },
];

export const WithRouteNavigation: StoryObj = {
  render: () => (
    <CollectionPage
      title="Studies"
      navigation={{
        label: 'Study views',
        selectedId: 'list',
        items: [
          { id: 'list', href: '#list', label: 'List' },
          { id: 'activity', href: '#activity', label: 'Activity' },
        ],
      }}
      read={{ state: 'ready', rows: records }}
      getRowId={(record) => record.id}
      columns={[
        { id: 'name', label: 'Study', role: 'primary', cell: (record) => record.name },
        { id: 'status', label: 'Status', role: 'status', cell: (record) => record.status },
      ]}
      query={{
        mode: 'local',
        search: (record) => record.name,
        filters: [{ id: 'status', label: 'Status', value: (record) => record.status }],
      }}
      empty="No studies."
    />
  ),
  play: async ({ canvas, userEvent }) => {
    await expect(canvas.getByRole('link', { name: 'Activity' })).toBeVisible();

    const find = canvas.getByRole('button', { name: 'Find in view' });

    await userEvent.click(canvas.getByRole('button', { name: 'Filter by status' }));
    await userEvent.keyboard('{Control>}f{/Control}');
    await expect(find).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(find);
    await userEvent.type(canvas.getByRole('searchbox'), 'cal');
    await expect(canvas.getByText('Calibration')).toBeVisible();
    await expect(canvas.queryByText('Replication')).not.toBeInTheDocument();
  },
};

function InspectedStudies(): ReactNode {
  const [activeId, setActiveId] = useState<string | undefined>('calibration');
  const active = records.find((record) => record.id === activeId);

  return (
    <CollectionPage
      title="Studies"
      read={{ state: 'ready', rows: records }}
      getRowId={(record) => record.id}
      activeRowId={activeId}
      rowAction={{ label: (record) => `Inspect ${record.name}`, onActivate: (record) => setActiveId(record.id) }}
      columns={[
        { id: 'name', label: 'Study', role: 'primary', cell: (record) => record.name },
        { id: 'status', label: 'Status', role: 'status', cell: (record) => record.status },
      ]}
      query={{
        mode: 'local',
        search: (record) => record.name,
        filters: [{ id: 'status', label: 'Status', value: (record) => record.status }],
      }}
      inspector={
        active === undefined
          ? undefined
          : {
              label: `${active.name} details`,
              content: (
                <PageInset>
                  <Stack>
                    <Row shouldSpaceBetween>
                      <Subheading>{active.name}</Subheading>
                      <Button onClick={() => setActiveId(undefined)}>Close</Button>
                    </Row>
                    <Muted>{`Status: ${active.status}`}</Muted>
                  </Stack>
                </PageInset>
              ),
            }
      }
      empty="No studies."
    />
  );
}

export const WithInspector: StoryObj = { render: () => <InspectedStudies /> };
