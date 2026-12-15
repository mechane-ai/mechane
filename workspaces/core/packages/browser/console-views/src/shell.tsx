import { Avatar } from '@mechane-ai/elements';
import { Toaster } from '@mechane-ai/elements/feedback';
import { DevToolsBar, MechaneApp, useDevToolsBar } from '@mechane-ai/elements/layout';
import type { ShellScopeSwitcher, SidebarGroup } from '@mechane-ai/elements/layout';
import { Menu } from '@mechane-ai/elements/overlays';
import { useTheme } from '@mechane-ai/elements/theme';
import type { Workspace } from '@mechane/protocol';
import { Grid2X2, SunMoon } from 'lucide-react';
import type { ReactNode } from 'react';

type WorkspaceSwitcherProps = {
  readonly workspaces: ReadonlyArray<Workspace>;
  readonly workspaceId: string;
  readonly onWorkspace: (id: string) => void;
};

function workspaceScope({ workspaces, workspaceId, onWorkspace }: WorkspaceSwitcherProps): ShellScopeSwitcher {
  const selected = workspaces.find((workspace) => workspace.id === workspaceId);
  const title = selected?.kind === 'personal' ? 'Personal' : (selected?.name ?? 'Workspace');
  const shared = workspaces.filter((workspace) => workspace.kind === 'shared');
  const personal = workspaces.filter((workspace) => workspace.kind === 'personal');

  return {
    label: `Workspace: ${title}`,
    title,
    icon: <Avatar label={title} fallback={title.slice(0, 1).toUpperCase()} size="sm" />,
    value: workspaceId,
    options: [...shared, ...personal].map((workspace) => ({
      value: workspace.id,
      label: workspace.kind === 'personal' ? 'Personal' : workspace.name,
      detail: workspace.kind === 'personal' ? workspace.name : 'Team workspace',
    })),
    onSelect: onWorkspace,
  };
}

function ThemeChoices(): ReactNode {
  const { preference, setPreference } = useTheme();

  return (
    <Menu.RadioGroup value={preference} onValueChange={setPreference} aria-label="Theme">
      <Menu.RadioItem value="system">System</Menu.RadioItem>
      <Menu.RadioItem value="light">Light</Menu.RadioItem>
      <Menu.RadioItem value="dark">Dark</Menu.RadioItem>
    </Menu.RadioGroup>
  );
}

type ConsoleShellProps = WorkspaceSwitcherProps & {
  readonly routeKey: string;
  readonly homeHref: string;
  readonly groups: ReadonlyArray<SidebarGroup>;
  readonly onNavigate?: (href: string) => void;
  readonly children: ReactNode;
  readonly shouldFocus?: boolean;
};

export function ConsoleShell(props: ConsoleShellProps): ReactNode {
  const { routeKey, homeHref, groups, onNavigate, children, shouldFocus = false } = props;
  const isDevToolsVisible = useDevToolsBar('mechane.devtools.visible');
  const area = { id: 'workspace', label: 'Workspace', icon: <Grid2X2 size={16} aria-hidden />, href: homeHref, groups };

  return (
    <>
      {/* elements 0.144 suppresses its own default toaster inside MechaneApp. */}
      <Toaster />
      <MechaneApp
        name="mechane"
        route={{ key: routeKey, areaId: shouldFocus ? null : area.id, title: 'Console' }}
        areas={[area]}
        onNavigate={onNavigate}
        scope={workspaceScope(props)}
        accountFooter={{
          menu: { label: 'Theme', icon: <SunMoon size={16} aria-hidden />, children: <ThemeChoices /> },
        }}
        bottomBar={isDevToolsVisible ? <DevToolsBar /> : null}
      >
        {shouldFocus ? (
          <main id="main" tabIndex={-1}>
            {children}
          </main>
        ) : (
          children
        )}
      </MechaneApp>
    </>
  );
}
