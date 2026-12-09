import type { Meta as StoryMeta, StoryObj } from '@storybook/react-vite';
import { FileText, Folder, Save } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CollectionSection, tableColumns, Timestamp } from '../../collections/src/index.ts';
import { Badge, Button, CopyValue, Muted, Stack, Status, Subheading, Text } from '../../core/src/index.ts';
import { AsyncRegion } from '../../feedback/src/async-region.tsx';
import { SkeletonText } from '../../feedback/src/skeleton.tsx';
import { Input, SettingsRow, SettingsSection, Switch } from '../../forms/src/index.ts';
import { PageNavigation } from '../../navigation/src/index.ts';
import { AppShell } from './app-shell.tsx';
import { ToolbarAction } from './page-toolbar.tsx';
import { ReadingColumn } from './reading-column.tsx';
import { RecordPage as PrimaryRecordPage, RecordPageParts as RecordPage } from './record-page.tsx';
import { Navigation, NavigationLink, SidebarLabel } from './sidebar.tsx';

const meta = {
  title: 'Layout/RecordPage',
  component: RecordPage.Layout,
  subcomponents: {
    Body: RecordPage.Body,
    Content: RecordPage.Content,
    Header: RecordPage.Header,
    Aside: RecordPage.Aside,
    SettingsSection,
    SettingsRow,
    PageNavigation,
  },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Supported. RecordPage is the default full-page destination for every collection row click-through (do not open a right-edge drawer or pop-out inspector over a list). It composes a record toolbar, focusable heading, optional header metadata row (Status, Badge, CopyValue ID, Timestamp), content, and optional properties. Put Header and the main content inside Content, with Aside as its sibling inside Body, and wrap Body in ReadingColumn or PageInset so content is not flush against the edge. On a cold load, pass isLoading and hasDescription on Header and { isPlaceholder: true, items } on Layout navigation to hold exact geometry with zero CLS. Applications supply routing, record data, actions, scrollRestorationId, and titleRef when a completed route change should focus the heading. SettingsSection groups existing SettingsRow controls without a second card or row style. PageNavigation links to independent pages using href and aria-current; use Tabs for panels within one page.',
      },
    },
  },
} satisfies StoryMeta;

export default meta;
type Story = StoryObj;

const pages = [
  { id: 'overview', label: 'Overview', href: '#example-record-overview' },
  { id: 'history', label: 'History', href: '#example-record-history' },
  { id: 'sharing', label: 'Sharing', href: '#example-record-sharing' },
];

function RecordExample(): ReactNode {
  const [selectedId, setSelectedId] = useState('overview');
  const titleRef = useRef<HTMLHeadingElement>(null);

  return (
    <AppShell
      sidebarHeader={<SidebarLabel>Example workspace</SidebarLabel>}
      sidebar={
        <Navigation label="Workspace">
          <NavigationLink href="#example-records" icon={<Folder size={16} />} isSelected>
            Records
          </NavigationLink>
        </Navigation>
      }
    >
      <RecordPage.Layout
        navigation={{ label: 'Record pages', items: pages, selectedId, onNavigate: ({ id }) => setSelectedId(id) }}
        backLabel="Records"
        backHref="#example-records"
        actions={<ToolbarAction icon={<Save size={16} aria-hidden />}>Save changes</ToolbarAction>}
      >
        <ReadingColumn>
          <RecordPage.Body>
            <RecordPage.Content>
              <RecordPage.Header
                title="Release checklist"
                description="A shared document for preparing the next release."
                icon={<FileText size={24} />}
                titleRef={titleRef}
              />
              {selectedId === 'overview' && (
                <SettingsSection title="Document">
                  <SettingsRow label="Name" controlId="record-example-name">
                    <Input id="record-example-name" defaultValue="Release checklist" />
                  </SettingsRow>
                  <SettingsRow label="Notify reviewers" controlId="record-example-notifications">
                    <Switch.Root id="record-example-notifications" defaultChecked>
                      <Switch.Thumb />
                    </Switch.Root>
                  </SettingsRow>
                </SettingsSection>
              )}
              {selectedId === 'history' && (
                <Stack>
                  <Subheading>History</Subheading>
                  <Text>Version 3 · Release review completed</Text>
                  <Muted>Version 2 · Added publication steps</Muted>
                </Stack>
              )}
              {selectedId === 'sharing' && (
                <Stack>
                  <Subheading>Sharing</Subheading>
                  <Text>Example team can edit</Text>
                  <Muted>Workspace members can view</Muted>
                </Stack>
              )}
              <div>
                <Button onClick={() => titleRef.current?.focus()}>Focus record title</Button>
              </div>
            </RecordPage.Content>
            <RecordPage.Aside>
              <Stack isCompact>
                <Subheading>Owner</Subheading>
                <Text>Example team</Text>
              </Stack>
              <Stack isCompact>
                <Subheading>Review</Subheading>
                <Muted>Two reviewers can edit this document.</Muted>
              </Stack>
            </RecordPage.Aside>
          </RecordPage.Body>
        </ReadingColumn>
      </RecordPage.Layout>
    </AppShell>
  );
}

export const Recommended: Story = { render: () => <RecordExample /> };

export const StackedProperties: Story = {
  ...Recommended,
  globals: { viewport: { value: 'narrow', isRotated: false } },
};

export const WithoutProperties: Story = {
  render: () => (
    <RecordPage.Layout backLabel="Shared documents and review checklists" backHref="#example-documents">
      <ReadingColumn>
        <RecordPage.Body>
          <RecordPage.Content>
            <RecordPage.Header
              title="An unusually long document title that remains readable when the window becomes narrow"
              description="Without an aside, the document uses the full centered content width."
            />
            <SettingsSection title="Display name">
              <SettingsRow label="Document name" controlId="single-column-name">
                <Input id="single-column-name" defaultValue="Planning document" />
              </SettingsRow>
            </SettingsSection>
          </RecordPage.Content>
        </RecordPage.Body>
      </ReadingColumn>
    </RecordPage.Layout>
  ),
};

export const LongRecordAtNarrowWidth: Story = {
  ...WithoutProperties,
  globals: { viewport: { value: 'narrow', isRotated: false } },
};

export const PageLinks: Story = {
  parameters: { layout: 'padded' },
  render: () => (
    <Stack>
      <PageNavigation label="Document pages" items={pages} selectedId="overview" />
      <Muted>These native links retain browser navigation, copying, and opening in another tab.</Muted>
    </Stack>
  ),
};

export const Meta: Story = {
  render: () => (
    <RecordPage.Layout
      backLabel="Runs"
      backHref="#example-runs"
      scrollRestorationId="run-record-meta"
      navigation={{ label: 'Run pages', items: pages, selectedId: 'overview' }}
    >
      <ReadingColumn>
        <RecordPage.Body>
          <RecordPage.Content>
            <RecordPage.Header
              title="Calibration sweep 42"
              description="Evaluated 128 checkpoints across the held-out suite."
              meta={
                <>
                  <Status tone="positive">Completed</Status>
                  <Badge>Production</Badge>
                  <CopyValue value="run_01j9x7k2m4" label="Copy run ID" />
                  <Timestamp dateTime="2026-12-07T22:15:00Z" label="Dec 7, 2026 · 22:15 UTC" />
                </>
              }
            />
            <Stack isCompact>
              <Subheading>Summary</Subheading>
              <Text>All checkpoints cleared the latency and accuracy gates.</Text>
            </Stack>
          </RecordPage.Content>
        </RecordPage.Body>
      </ReadingColumn>
    </RecordPage.Layout>
  ),
};

export const Loading: Story = {
  render: () => (
    <RecordPage.Layout
      backLabel="Runs"
      backHref="#example-runs"
      scrollRestorationId="run-record-loading"
      navigation={{ isPlaceholder: true, items: pages.map(({ id, label }) => ({ id, label })) }}
    >
      <ReadingColumn>
        <RecordPage.Body>
          <RecordPage.Content>
            <RecordPage.Header isLoading hasDescription meta={<SkeletonText width="20ch" />} />
            <AsyncRegion state="pending" label="Loading run details" placeholder={<SkeletonText lines={4} />} />
          </RecordPage.Content>
        </RecordPage.Body>
      </ReadingColumn>
    </RecordPage.Layout>
  ),
};

export const Compact: Story = {
  render: () => (
    <RecordPage.Layout backLabel="Traces" backHref="#example-traces" scrollRestorationId="trace-record-compact">
      <ReadingColumn>
        <RecordPage.Body>
          <RecordPage.Content>
            <RecordPage.Header
              isCompact
              title="trace_01j9x7k2m4"
              description="Compact operational record title using the section heading scale."
              meta={
                <>
                  <Status tone="positive">Completed</Status>
                  <CopyValue value="trace_01j9x7k2m4" label="Copy trace ID" />
                </>
              }
            />
            <RecordPage.Header isCompact isLoading hasDescription />
          </RecordPage.Content>
        </RecordPage.Body>
      </ReadingColumn>
    </RecordPage.Layout>
  ),
};

const runCheckpoints = [
  { id: 'ckpt-1', step: 'step-0100', status: 'Passed', loss: 0.412, delta: '-0.08' },
  { id: 'ckpt-2', step: 'step-0200', status: 'Passed', loss: 0.365, delta: '-0.05' },
  { id: 'ckpt-3', step: 'step-0300', status: 'Flagged', loss: 0.391, delta: '+0.03' },
] as const;

type RunCheckpoint = (typeof runCheckpoints)[number];

const checkpointColumns = [
  tableColumns.primary<RunCheckpoint>({ id: 'step', label: 'Checkpoint', text: (row) => row.step }),
  tableColumns.status<RunCheckpoint>({
    id: 'status',
    label: 'Gate',
    value: (row) => row.status,
    tone: (row) => (row.status === 'Passed' ? 'positive' : 'warning'),
  }),
  tableColumns.number<RunCheckpoint>({
    id: 'loss',
    label: 'Validation loss',
    value: (row) => row.loss,
    format: { minimumFractionDigits: 3, maximumFractionDigits: 3 },
    secondary: (row) => row.delta,
  }),
];

export const TabbedRecordView: Story = {
  render: () => (
    <PrimaryRecordPage.View
      backLabel="Runs"
      backHref="#example-runs"
      title="Calibration sweep 42"
      meta={<Status tone="positive">Completed</Status>}
      action={{ kind: 'copy', label: 'Copy run ID', value: 'run_01j9x7k2m4' }}
      body={{
        kind: 'tabs',
        label: 'Run sections',
        defaultSelectedId: 'checkpoints',
        items: [
          {
            id: 'overview',
            label: 'Overview',
            bleed: 'inset',
            content: (
              <Stack isCompact>
                <Subheading>Summary</Subheading>
                <Text>All checkpoints cleared the latency and accuracy gates.</Text>
              </Stack>
            ),
          },
          {
            id: 'checkpoints',
            label: 'Checkpoints',
            bleed: 'full',
            content: (
              <CollectionSection
                title="Checkpoints"
                read={{ status: 'ready', data: runCheckpoints }}
                getRowId={(row) => row.id}
                rowAction={{ href: (row) => `#checkpoints/${row.id}`, label: (row) => `Open ${row.step}` }}
                columns={checkpointColumns}
                query={{
                  mode: 'local',
                  search: (row) => row.step,
                  filters: [{ id: 'status', label: 'Gate', value: (row) => row.status }],
                }}
                empty="No checkpoints."
              />
            ),
          },
        ],
      }}
    />
  ),
};
