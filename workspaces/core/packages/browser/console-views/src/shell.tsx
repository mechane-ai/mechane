import { Avatar } from '@mechane-ai/elements';
import {
  AppShell,
  DevToolsBar,
  Navigation,
  SidebarFooter,
  SidebarSwitcher,
  useDevToolsBar,
} from '@mechane-ai/elements/layout';
import type { Workspace } from '@mechane/protocol';
import type { ReactNode } from 'react';

type WorkspaceSwitcherProps = {
  readonly workspaces: ReadonlyArray<Workspace>;
  readonly workspaceId: string;
  readonly onWorkspace: (id: string) => void;
};

function WorkspaceSwitcher({ workspaces, workspaceId, onWorkspace }: WorkspaceSwitcherProps): ReactNode {
  const selected = workspaces.find((workspace) => workspace.id === workspaceId);

  const selectedLabel =
    selected === undefined ? 'Workspace' : selected.kind === 'personal' ? 'Personal' : selected.name;

  const shared = workspaces.filter((workspace) => workspace.kind === 'shared');
  const personal = workspaces.filter((workspace) => workspace.kind === 'personal');

  const options = [...shared, ...personal].map((workspace) => ({
    value: workspace.id,
    label: workspace.kind === 'personal' ? 'Personal' : workspace.name,
    detail: workspace.kind === 'personal' ? workspace.name : 'Team workspace',
  }));

  return (
    <SidebarSwitcher
      label={`Workspace: ${selectedLabel}`}
      title={selectedLabel}
      icon={<Avatar label={selectedLabel} fallback={selectedLabel.slice(0, 1).toUpperCase()} size="sm" />}
      value={workspaceId}
      options={options}
      onSelect={onWorkspace}
    />
  );
}

export function ConsoleShell({
  workspaces,
  workspaceId,
  onWorkspace,
  homeLink,
  accountLink,
  children,
  shouldFocus = false,
}: {
  readonly workspaces: ReadonlyArray<Workspace>;
  readonly workspaceId: string;
  readonly onWorkspace: (id: string) => void;
  readonly homeLink: ReactNode;
  readonly accountLink: ReactNode;
  readonly children: ReactNode;
  readonly shouldFocus?: boolean;
}): ReactNode {
  const isDevToolsVisible = useDevToolsBar('mechane.devtools.visible');

  return (
    <AppShell
      mainId="main"
      bottomBar={isDevToolsVisible ? <DevToolsBar /> : null}
      sidebarHeader={<WorkspaceSwitcher workspaces={workspaces} workspaceId={workspaceId} onWorkspace={onWorkspace} />}
      sidebar={homeLink}
      shouldFocus={shouldFocus}
      footer={
        <SidebarFooter layout="navigation">
          <Navigation label="Account">{accountLink}</Navigation>
        </SidebarFooter>
      }
    >
      {children}
    </AppShell>
  );
}
