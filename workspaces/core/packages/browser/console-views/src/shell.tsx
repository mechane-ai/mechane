import { Avatar, Button, Muted } from '@mechane-ai/elements';
import {
  AppShell,
  DevToolsBar,
  Navigation,
  SidebarFooter,
  SidebarLabel,
  useDevToolsBar,
} from '@mechane-ai/elements/layout';
import { Menu } from '@mechane-ai/elements/overlays';
import type { Workspace } from '@mechane/protocol';
import * as stylex from '@stylexjs/stylex';
import { ChevronDown } from 'lucide-react';
import type { ReactNode } from 'react';

const styles = stylex.create({ workspaceTrigger: { width: '100%' } });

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
    description: workspace.kind === 'personal' ? workspace.name : 'Team workspace',
  }));

  return (
    <Menu.Root>
      <Menu.Trigger
        render={
          <Button
            variant="ghost"
            aria-label={`Workspace: ${selectedLabel}`}
            title={selectedLabel}
            xstyle={styles.workspaceTrigger}
          />
        }
      >
        <Avatar label={selectedLabel} fallback={selectedLabel.slice(0, 1).toUpperCase()} size="sm" />
        <SidebarLabel shouldGrow>
          <span>{selectedLabel}</span>
          <ChevronDown size={16} aria-hidden />
        </SidebarLabel>
      </Menu.Trigger>
      <Menu.Popup align="start">
        <Menu.RadioGroup value={workspaceId} onValueChange={onWorkspace}>
          {options.map((option) => (
            <Menu.RadioItem key={option.value} value={option.value}>
              <span>{option.label}</span>
              <Muted>{option.description}</Muted>
            </Menu.RadioItem>
          ))}
        </Menu.RadioGroup>
      </Menu.Popup>
    </Menu.Root>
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
