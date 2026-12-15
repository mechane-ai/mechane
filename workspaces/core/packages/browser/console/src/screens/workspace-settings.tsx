import { Stack, Status } from '@mechane-ai/elements';
import { detailItems, Details, detailsSurface } from '@mechane-ai/elements/collections';
import { formSurface } from '@mechane-ai/elements/forms';
import type { FormSubmitResult } from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import type { WorkspaceTab } from '@mechane-ai/elements/layout';
import { browserAuthenticationMessage, completeBrowserAuthentication } from '@mechane/console-data';
import type { ConsoleData, ViewerSession } from '@mechane/console-data';
import { BrowserAuthenticationPath, MembershipRole } from '@mechane/protocol';
import type { Workspace } from '@mechane/protocol';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigationPreferences } from '../navigation-preferences.tsx';
import { RouteLink } from '../navigation.tsx';
import { useMcpConnections } from '../reads.ts';
import { DataStatus } from './data-status.tsx';
import { useSharingTab } from './sharing-grants.tsx';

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
  const [selectedId, onSelect] = useState('general');
  const isOwner = workspace.role === MembershipRole.Owner;
  const sharing = useSharingTab(data, isOwner && selectedId === 'sharing');

  async function signOut(): Promise<FormSubmitResult<Record<string, never>>> {
    const lifetime = new AbortController();
    globalThis.addEventListener('pagehide', () => lifetime.abort(), { once: true, signal: lifetime.signal });

    try {
      await Promise.allSettled([data.clearScope()]);
      const destination = await completeBrowserAuthentication({
        url: new URL(BrowserAuthenticationPath.SignOut, globalThis.location.origin),
        signal: lifetime.signal,
      });

      globalThis.location.assign(destination.href);

      return { status: 'ok' };
    } catch (failure) {
      return { status: 'error', message: browserAuthenticationMessage({ failure }) };
    } finally {
      lifetime.abort();
    }
  }

  const general: WorkspaceTab<void> = {
    id: 'general',
    label: 'General',
    body: {
      kind: 'single',
      surface: formSurface({
        initialValue: {},
        submitLabel: 'Sign out',
        pendingLabel: 'Signing out…',
        onSubmit: signOut,
        actionsAlign: 'start',
        children: (
          <Stack>
            <Details
              items={[
                detailItems.text('Workspace', workspace.name),
                detailItems.text('Signed in as', session.principal.name),
              ]}
            />
            {hasPersistenceError && (
              <Status tone="negative">This browser could not save your pins and recent agents.</Status>
            )}
            {isOwner && <ConnectionsLink data={data} />}
            <DataStatus data={data} />
          </Stack>
        ),
      }),
    },
  };

  const about: WorkspaceTab<void> = {
    id: 'about',
    label: 'About',
    body: {
      kind: 'single',
      surface: detailsSurface({
        fields: [
          detailItems.text('Product', 'mechane'),
          detailItems.link('Documentation', 'mechane on GitHub', 'https://github.com/mechane-ai/mechane', undefined, {
            isExternal: true,
          }),
          detailItems.link('Licenses', 'Open-source notices', '/console/THIRD_PARTY_LICENSES.txt'),
        ],
      }),
    },
  };

  return (
    <WorkspacePage
      title="Settings"
      body={{
        kind: 'tabs',
        label: 'Settings sections',
        selectedId: !isOwner && selectedId === 'sharing' ? 'general' : selectedId,
        onSelect,
        tabs: isOwner ? [general, sharing, about] : [general, about],
      }}
    />
  );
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
