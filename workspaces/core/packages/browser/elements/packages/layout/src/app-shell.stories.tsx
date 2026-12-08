import type { Meta, StoryObj } from '@storybook/react-vite';
import * as stylex from '@stylexjs/stylex';
import {
  Archive,
  ChevronDown,
  FileText,
  Folder,
  LayoutGrid,
  LogOut,
  Plus,
  RefreshCw,
  Server,
  Settings,
} from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import { Avatar, Button, Heading, Muted, Stack } from '../../core/src/index.ts';
import { Panel } from '../../core/src/surfaces.tsx';
import { Select } from '../../forms/src/select.tsx';
import { isCurrentPageClick } from '../../navigation/src/index.ts';
import { Menu } from '../../overlays/src/index.ts';
import { AppShell } from './app-shell.tsx';
import { DevToolsBar } from './devtools-bar.tsx';
import { NavigationRail } from './navigation-rail.tsx';
import type { NavigationRailLink } from './navigation-rail.tsx';
import { PageLayout } from './page-layout.tsx';
import { PageToolbar, ToolbarAction } from './page-toolbar.tsx';
import { ReadingColumn } from './reading-column.tsx';
import {
  Navigation,
  NavigationItem,
  NavigationLink,
  NavigationSection,
  SidebarFooter,
  SidebarLabel,
} from './sidebar.tsx';

const meta = {
  title: 'Layout/AppShell',
  component: AppShell,
  subcomponents: {
    PageToolbar,
    ToolbarAction,
    ReadingColumn,
    Navigation,
    NavigationItem,
    NavigationLink,
    NavigationSection,
    SidebarLabel,
    SidebarFooter,
    NavigationRail,
  },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Supported. AppShell owns the expanded sidebar, collapsed rail, and phone drawer. The sidebar header owns its inset. Put workspace controls in sidebarControls so the shell aligns their edges with page links. Its desktop collapsed state centres content, and the drawer restores the expanded inset. Supplying rail adds a permanent area rail beside the contextual sidebar. NavigationRail takes ordered links, the current area, and an optional action. The application owns URLs, selection, routing, preloading, and the action. A rail uses icon links with managed tooltips on desktop and visible labels in the drawer. The toolbar toggle hides the contextual sidebar while retaining the rail. Without rail, collapse shows each page icon. Focus mode hides navigation while retaining the expansion preference. Navigation groups NavigationLink destinations or NavigationItem actions; NavigationSection owns the label inset and spacing for related groups. SidebarLabel hides supporting text on the collapsed sidebar. SidebarFooter groups persistent controls in the contextual pane. PageToolbar owns its outer separator, optional leading control, and view choices. ToolbarAction supplies resource actions with concise labels. ReadingColumn centres a form or detail view; tables stay flush in the main area. Inspect the final item in a short viewport, use the phone examples to inspect dismissal and focus, and open the desktop icon tooltips with pointer and keyboard.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const styles = stylex.create({ headerControl: { width: '100%' } });

const workspaceOptions = [
  { value: 'example', label: 'Example collection' },
  { value: 'personal', label: 'Personal collection' },
];

function WorkspaceHeader(): ReactNode {
  return (
    <Select.Root items={workspaceOptions} defaultValue="example">
      <Select.Trigger variant="ghost" aria-label="Workspace" xstyle={styles.headerControl}>
        <Avatar label="Example collection" fallback="EC" size="sm" />
        <SidebarLabel shouldGrow>
          <Select.Value />
          <Select.Icon>
            <ChevronDown size={16} aria-hidden />
          </Select.Icon>
        </SidebarLabel>
      </Select.Trigger>
      <Select.Popup>
        <Select.List>
          {workspaceOptions.map((workspace) => (
            <Select.Item key={workspace.value} value={workspace.value}>
              <Select.ItemText>{workspace.label}</Select.ItemText>
            </Select.Item>
          ))}
        </Select.List>
      </Select.Popup>
    </Select.Root>
  );
}

function CollectionShell({
  hasHeaderControl = false,
  bottomBar,
}: {
  readonly hasHeaderControl?: boolean;
  readonly bottomBar?: ReactNode;
}): ReactNode {
  const [view, setView] = useState('Release notes');

  return (
    <AppShell
      bottomBar={bottomBar}
      sidebarHeader={hasHeaderControl ? <WorkspaceHeader /> : <SidebarLabel>Example collection</SidebarLabel>}
      sidebar={
        <Navigation label="Collection">
          <NavigationItem
            icon={<FileText size={16} />}
            isSelected={view === 'Release notes'}
            onClick={() => setView('Release notes')}
          >
            Release notes
          </NavigationItem>
          <NavigationItem
            icon={<Archive size={16} />}
            isSelected={view === 'Archive'}
            onClick={() => setView('Archive')}
          >
            Archive
          </NavigationItem>
          <NavigationLink icon={<Folder size={16} />} href="#shared-collection">
            Shared collection with a long descriptive name
          </NavigationLink>
        </Navigation>
      }
      footer={
        <SidebarFooter>
          <Folder size={16} aria-hidden />
          <SidebarLabel>Example workspace</SidebarLabel>
        </SidebarFooter>
      }
    >
      <PageLayout
        title={view}
        actions={
          <>
            <ToolbarAction aria-label="Refresh items">
              <RefreshCw size={16} aria-hidden />
            </ToolbarAction>
            <ToolbarAction icon={<Plus size={16} aria-hidden />}>Create item</ToolbarAction>
          </>
        }
      >
        <ReadingColumn>
          <Stack>
            <Heading>{view}</Heading>
            <Panel>
              <Stack isCompact>
                <Muted>
                  This content remains readable when the sidebar collapses or the navigation moves into a drawer.
                </Muted>
                <div>
                  <Button>View details</Button>
                </div>
              </Stack>
            </Panel>
          </Stack>
        </ReadingColumn>
      </PageLayout>
    </AppShell>
  );
}

export const Recommended: Story = { render: () => <CollectionShell /> };
export const HeaderControl: Story = { render: () => <CollectionShell hasHeaderControl /> };
export const PhoneNavigation: Story = { ...Recommended, globals: { viewport: { value: 'narrow', isRotated: false } } };

const areas = [
  { label: 'Workspace', icon: <LayoutGrid size={16} aria-hidden />, pages: ['Overview', 'People', 'Tools'] },
  {
    label: 'Infra',
    icon: <Server size={16} aria-hidden />,
    pages: ['Systems', 'Previews', ...Array.from({ length: 16 }, (_, index) => `Environment ${index + 1}`)],
  },
  {
    label: 'Settings',
    icon: <Settings size={16} aria-hidden />,
    pages: ['My profile', 'Preferences', 'Connected accounts'],
  },
] as const;

function AreaShell(): ReactNode {
  const [area, setArea] = useState<(typeof areas)[number]>(areas[0]);
  const [page, setPage] = useState<string>(areas[0].pages[0]);
  const [shouldFocus, setShouldFocus] = useState(false);
  const [isSignedOut, setIsSignedOut] = useState(false);

  if (isSignedOut) {
    return <Button onClick={() => setIsSignedOut(false)}>Return to workspace</Button>;
  }

  const areaLinks = areas.map((item): NavigationRailLink => ({
    label: item.label,
    icon: item.icon,
    href: `#${item.label.toLowerCase()}`,
    target: '_self',
    isCurrent: item === area,
    onClick: (event) => {
      if (!isCurrentPageClick(event)) {
        return;
      }

      event.preventDefault();
      setArea(item);
      setPage(item.pages[0]);
    },
  }));

  return (
    <AppShell
      shouldFocus={shouldFocus}
      rail={<NavigationRail label="Workspace areas" links={areaLinks.filter((item) => item.label !== 'Settings')} />}
      railFooter={{
        navigation: { label: 'Settings', links: areaLinks.filter((item) => item.label === 'Settings') },
        menu: {
          label: 'Account menu, PO',
          icon: <Avatar label="Preview Operator" fallback="PO" size="sm" shape="circle" />,
          children: (
            <Menu.Group>
              <Menu.GroupLabel>Preview Operator</Menu.GroupLabel>
              <Menu.Separator />
              <Menu.Item onSelect={() => setIsSignedOut(true)}>
                <LogOut size={16} aria-hidden />
                Sign out
              </Menu.Item>
            </Menu.Group>
          ),
        },
      }}
      sidebarHeader={<SidebarLabel>{area.label}</SidebarLabel>}
      sidebar={
        <Navigation label="Pages">
          {area.pages.map((name) => (
            <NavigationLink
              key={name}
              href={`#${name.toLowerCase().replaceAll(' ', '-')}`}
              target="_self"
              icon={<FileText size={16} aria-hidden />}
              isSelected={page === name}
              onClick={(event) => {
                if (!isCurrentPageClick(event)) {
                  return;
                }

                event.preventDefault();
                setPage(name);
              }}
            >
              {name}
            </NavigationLink>
          ))}
          <NavigationLink href="data:text/plain,Workspace%20guide" download="workspace-guide.txt">
            Download workspace guide
          </NavigationLink>
        </Navigation>
      }
    >
      <PageLayout
        title={page}
        leading={
          page !== area.pages[0] && (
            <ToolbarAction onClick={() => setPage(area.pages[0])}>Back to {area.pages[0]}</ToolbarAction>
          )
        }
        actions={
          <ToolbarAction onClick={() => setShouldFocus((value) => !value)}>
            {shouldFocus ? 'Leave focus mode' : 'Enter focus mode'}
          </ToolbarAction>
        }
      >
        <ReadingColumn>
          <Muted>Switch areas, collapse the page list, or open navigation on a phone.</Muted>
        </ReadingColumn>
      </PageLayout>
    </AppShell>
  );
}

export const AreaNavigation: Story = { render: () => <AreaShell /> };

export const PhoneAreaNavigation: Story = {
  ...AreaNavigation,
  tags: ['interaction'],
  globals: { viewport: { value: 'narrow', isRotated: false } },
  play: async ({ canvas, canvasElement, userEvent }) => {
    const phone = canvas.queryByRole('button', { name: 'Open navigation' });

    if (phone !== null) {
      await userEvent.click(phone);
    }

    const navigation =
      phone === null ? canvas : within(await within(canvasElement.ownerDocument.body).findByRole('dialog'));

    await userEvent.click(navigation.getByRole('link', { name: 'Download workspace guide' }));
    await expect(navigation.getByRole('link', { name: 'People' })).toBeVisible();
    await userEvent.click(navigation.getByRole('link', { name: 'People' }));

    const toggleName = phone === null ? 'Collapse navigation' : 'Open navigation';

    await expect(await canvas.findByRole('button', { name: 'Back to Overview' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: toggleName })).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Enter focus mode' }));
    await expect(canvas.queryByRole('button', { name: toggleName })).toBeNull();
    await userEvent.click(canvas.getByRole('button', { name: 'Leave focus mode' }));
    await expect(canvas.getByRole('button', { name: toggleName })).toBeVisible();
  },
};

export const ToolbarWithoutNavigation: Story = {
  render: () => (
    <PageToolbar
      title="An item with a long descriptive name and a bounded toolbar"
      actions={<ToolbarAction icon={<Plus size={16} aria-hidden />}>Create item</ToolbarAction>}
    />
  ),
};

export const ToolbarWithManyActions: Story = {
  render: () => (
    <PageToolbar
      title="Connected accounts"
      actions={
        <>
          <ToolbarAction>Find</ToolbarAction>
          <ToolbarAction>Filter</ToolbarAction>
          <ToolbarAction>Display</ToolbarAction>
          <ToolbarAction>Create account</ToolbarAction>
        </>
      }
    />
  ),
};

export const PersistentNavigation: Story = {
  tags: ['interaction'],
  render: () => (
    <AppShell
      sidebarHeader={<SidebarLabel>Example workspace</SidebarLabel>}
      sidebarControls={<WorkspaceHeader />}
      sidebar={
        <Navigation label="Collections">
          {Array.from({ length: 18 }, (_, index) => `Collection ${index + 1}`).map((label) => (
            <NavigationLink key={label} icon={<Folder size={16} />} href={`#${label.replaceAll(' ', '-')}`}>
              {label}
            </NavigationLink>
          ))}
        </Navigation>
      }
      footer={
        <SidebarFooter layout="navigation">
          <Navigation label="Account">
            <NavigationLink icon={<Settings size={16} />} href="#account-settings">
              Account settings
            </NavigationLink>
            <NavigationItem icon={<LogOut size={16} />}>Sign out</NavigationItem>
          </Navigation>
        </SidebarFooter>
      }
    >
      <PageLayout title="Collections">
        <ReadingColumn>
          <Muted>The account controls remain below the scrolling collection list.</Muted>
        </ReadingColumn>
      </PageLayout>
    </AppShell>
  ),
  play: async ({ canvas, canvasElement, userEvent }) => {
    const phone = canvas.queryByRole('button', { name: 'Open navigation' });

    if (phone !== null) {
      await userEvent.click(phone);
    }

    const navigation =
      phone === null ? canvas : within(await within(canvasElement.ownerDocument.body).findByRole('dialog'));

    const controls = navigation.getByLabelText('Workspace');
    const link = navigation.getByRole('link', { name: 'Collection 1' });
    const region = navigation.getByRole('region', { name: 'Navigation links' }).getBoundingClientRect();
    const bounds = controls.getBoundingClientRect();
    const row = link.getBoundingClientRect();

    await expect(bounds.left).toBeGreaterThan(region.left);
    await expect(bounds.right).toBeLessThan(region.right);
    await expect(bounds.left).toBeCloseTo(row.left, 0);
    await expect(bounds.right).toBeCloseTo(row.right, 0);

    if (phone === null) {
      await userEvent.click(canvas.getByRole('button', { name: 'Collapse navigation' }));
      await expect(controls).not.toBeVisible();
      await userEvent.click(canvas.getByRole('button', { name: 'Expand navigation' }));
      await expect(controls).toBeVisible();
    } else {
      await userEvent.click(navigation.getByRole('button', { name: 'Close navigation' }));
    }
  },
};

export const WithBottomBar: Story = { render: () => <CollectionShell bottomBar={<DevToolsBar />} /> };

export const ActiveBottomBar: Story = {
  render: () => (
    <CollectionShell
      bottomBar={
        <DevToolsBar tone="accent" actions="Operator session">
          Acting as a member
        </DevToolsBar>
      }
    />
  ),
};
