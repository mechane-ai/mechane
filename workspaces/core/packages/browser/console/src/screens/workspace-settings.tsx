import { Button, Muted, Stack, Status, TextLink } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { toast } from '@mechane-ai/elements/feedback';
import { SettingsSection } from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import type { WorkspaceTab } from '@mechane-ai/elements/layout';
import { browserAuthenticationMessage, completeBrowserAuthentication } from '@mechane/console-data';
import type { ConsoleData, ViewerSession } from '@mechane/console-data';
import { BrowserAuthenticationPath, MembershipRole } from '@mechane/protocol';
import type { Workspace } from '@mechane/protocol';
import { HttpMethod } from '@mechane/records';
import { useState } from 'react';
import type { ReactNode, SubmitEvent } from 'react';
import { useNavigationPreferences } from '../navigation-preferences.tsx';
import { RouteLink } from '../navigation.tsx';
import { useMcpConnections } from '../reads.ts';
import { DataStatus } from './data-status.tsx';
import { SharingGrants } from './sharing-grants.tsx';

type FinishSignOutInput = { readonly lifetime: AbortController };

export function WorkspaceSettings({
  data,
  session,
  workspace,
}: {
  readonly data: ConsoleData;
  readonly session: ViewerSession;
  readonly workspace: Workspace;
}): ReactNode {
  const { hasPersistenceError } = useNavigationPreferences();
  const [isSigningOut, setSigningOut] = useState(false);

  function finishSignOut({ lifetime }: FinishSignOutInput): void {
    const authentication = completeBrowserAuthentication({
      url: new URL(BrowserAuthenticationPath.SignOut, globalThis.location.origin),
      signal: lifetime.signal,
    });

    void authentication.then(
      (destination) => {
        lifetime.abort();
        globalThis.location.assign(destination.href);
      },
      (failure: unknown) => {
        lifetime.abort();
        toast.error({ title: 'Could not sign out', description: browserAuthenticationMessage({ failure }) });
        setSigningOut(false);
      },
    );
  }

  function signOut(event: SubmitEvent<HTMLFormElement>): void {
    event.preventDefault();

    if (isSigningOut) {
      return;
    }

    const lifetime = new AbortController();

    globalThis.addEventListener('pagehide', () => lifetime.abort(), { once: true, signal: lifetime.signal });
    setSigningOut(true);
    void data.clearScope().then(
      () => finishSignOut({ lifetime }),
      () => finishSignOut({ lifetime }),
    );
  }

  const generalTab: WorkspaceTab = {
    id: 'general',
    label: 'General',
    content: {
      kind: 'single',
      bleed: 'reading',
      surface: (
        <Stack>
          <SettingsSection title="Workspace">
            <Details items={[{ label: 'Name', value: workspace.name }]} />
            {hasPersistenceError && (
              <Status tone="negative">This browser could not save your pins and recent agents.</Status>
            )}
          </SettingsSection>
          <SettingsSection title="Account">
            <Details
              items={[
                { label: 'Signed in as', value: session.principal.name },
                {
                  label: 'Session',
                  value: (
                    <form method={HttpMethod.Post} action={BrowserAuthenticationPath.SignOut} onSubmit={signOut}>
                      <Button type="submit" isPending={isSigningOut} pendingLabel="Signing out…">
                        Sign out
                      </Button>
                    </form>
                  ),
                },
              ]}
            />
          </SettingsSection>
          {workspace.role === MembershipRole.Owner && <ConnectionsLink data={data} />}
          <DataStatus data={data} />
        </Stack>
      ),
    },
  };

  const aboutTab: WorkspaceTab = {
    id: 'about',
    label: 'About',
    content: { kind: 'single', bleed: 'reading', surface: <AboutSettings /> },
  };

  const tabs: readonly [WorkspaceTab, WorkspaceTab, ...ReadonlyArray<WorkspaceTab>] =
    workspace.role === MembershipRole.Owner
      ? [
          generalTab,
          {
            id: 'sharing',
            label: 'Sharing',
            content: { kind: 'single', bleed: 'reading', surface: <SharingGrants data={data} /> },
          },
          aboutTab,
        ]
      : [generalTab, aboutTab];

  return <WorkspacePage title="Settings" body={{ kind: 'tabs', label: 'Settings sections', tabs }} />;
}

function ConnectionsLink({ data }: { readonly data: ConsoleData }): ReactNode {
  const connections = useMcpConnections(data);

  if (connections.kind === 'pending' || (connections.kind === 'ready' && connections.value.connections.length === 0)) {
    return null;
  }

  return (
    <RouteLink to="/" search={{ view: 'connections', workspace: data.workspace.id }}>
      Personal connections
    </RouteLink>
  );
}

function AboutSettings(): ReactNode {
  return (
    <SettingsSection title="About">
      <Stack isCompact>
        <TextLink href="https://github.com/mechane-ai/mechane" target="_blank" rel="noreferrer">
          Documentation
        </TextLink>
        <TextLink href="/console/THIRD_PARTY_LICENSES.txt">Open-source notices</TextLink>
        <Muted>mechane</Muted>
      </Stack>
    </SettingsSection>
  );
}
