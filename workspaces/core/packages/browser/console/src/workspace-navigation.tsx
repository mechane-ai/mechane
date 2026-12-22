import { AgentAvatar } from '@mechane-ai/elements';
import type { SidebarGroup, SidebarLink } from '@mechane-ai/elements/layout';
import { canRetainResult } from '@mechane/console-data';
import type { ConsoleData, ViewerSession } from '@mechane/console-data';
import { ConsoleShell } from '@mechane/console-views';
import { MembershipRole } from '@mechane/protocol';
import { useRouter, useRouterState } from '@tanstack/react-router';
import { CalendarClock, FileText, Grid2X2, Plug, Settings } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { hasExoRequest, managedDestination } from './managed-navigation.ts';
import { useManagedAgent } from './managed-reads.ts';
import { useMechAppearance } from './mech-appearance.tsx';
import { useNavigationPreferences } from './navigation-preferences.tsx';
import type { ConsoleLocation } from './types.ts';

type WorkspaceNavigationProps = {
  readonly data: ConsoleData | undefined;
  readonly session: ViewerSession;
  readonly location: ConsoleLocation & { readonly workspace: string };
  readonly restoration: number;
  readonly onWorkspace: (id: string) => void;
  readonly children: ReactNode;
};

type Shortcut = { readonly owner: ConsoleData; readonly label: string };

export function WorkspaceNavigation({
  data,
  session,
  location,
  restoration,
  onWorkspace,
  children,
}: WorkspaceNavigationProps): ReactNode {
  const router = useRouter();
  const href = useRouterState({ select: (state) => state.location.href });
  const { pinned, recent } = useNavigationPreferences();
  const [shortcuts, setShortcuts] = useState<ReadonlyMap<string, Shortcut>>(new Map());
  const { workspace, agent, view } = location;
  const homeHref = router.buildLocation({ to: '/', search: { workspace } }).publicHref;

  const updateShortcut = useCallback((id: string, shortcut: Shortcut | undefined) => {
    setShortcuts((previous) => {
      const next = new Map(previous);

      if (shortcut === undefined) {
        next.delete(id);
      } else {
        next.set(id, shortcut);
      }

      return next;
    });
  }, []);

  const groups: Array<SidebarGroup> = [
    {
      label: 'Overview',
      links: [
        {
          id: 'agents',
          label: 'Agents',
          href: homeHref,
          isSelected: agent === undefined && view === undefined && !hasExoRequest(location),
          icon: <Grid2X2 size={16} aria-hidden />,
        },
        {
          id: 'deployments',
          label: 'Deployments',
          href: router.buildLocation({ to: '/', search: { workspace, view: 'deployments' } }).publicHref,
          isSelected: agent === undefined && view === 'deployments',
          icon: <CalendarClock size={16} aria-hidden />,
        },
        {
          id: 'files',
          label: 'Files',
          href: router.buildLocation({ to: '/', search: { workspace, view: 'files' } }).publicHref,
          isSelected: agent === undefined && view === 'files',
          icon: <FileText size={16} aria-hidden />,
        },
      ],
    },
  ];

  function shortcutLinks(ids: ReadonlyArray<string>): ReadonlyArray<SidebarLink> {
    return ids.flatMap((id) => {
      const shortcut = shortcuts.get(id);

      if (shortcut === undefined || shortcut.owner !== data) {
        return [];
      }

      return [
        {
          id,
          label: shortcut.label,
          href: router.buildLocation(managedDestination({ workspace, agent: id })).publicHref,
          icon: <ShortcutAvatar id={id} />,
          isSelected: agent === id,
        },
      ];
    });
  }

  const unpinned = recent.filter((id) => !pinned.includes(id));
  const pinnedLinks = shortcutLinks(pinned);
  const recentLinks = shortcutLinks(unpinned);

  // Stable destinations precede shortcuts whose labels arrive independently.
  const account: Array<SidebarLink> = [];
  const isOwner = data?.workspace.role === MembershipRole.Owner;

  account.push({
    id: 'settings',
    label: 'Settings',
    href: router.buildLocation({ to: '/', search: { workspace, view: 'definition' } }).publicHref,
    isSelected: view === 'definition' || (!isOwner && view === 'connections'),
    icon: <Settings size={16} aria-hidden />,
  });

  if (isOwner) {
    account.push({
      id: 'connections',
      label: 'Personal connections',
      href: router.buildLocation({ to: '/', search: { workspace, view: 'connections' } }).publicHref,
      isSelected: view === 'connections',
      icon: <Plug size={16} aria-hidden />,
    });
  }

  groups.push({ label: 'Account', links: account });

  if (pinnedLinks.length > 0) {
    groups.push({ label: 'Pinned', links: pinnedLinks });
  }

  if (recentLinks.length > 0) {
    groups.push({ label: 'Recent', links: recentLinks });
  }

  return (
    <ConsoleShell
      routeKey={JSON.stringify([href, restoration])}
      homeHref={homeHref}
      groups={groups}
      workspaceId={workspace}
      workspaces={session.workspaces}
      onWorkspace={onWorkspace}
      onNavigate={(target) => {
        void router.navigate({ href: target });
      }}
      shouldFocus={location.artifact !== undefined}
    >
      {data !== undefined &&
        [...pinned, ...unpinned].map((id) => <ShortcutRead key={id} id={id} data={data} update={updateShortcut} />)}
      {children}
    </ConsoleShell>
  );
}

function ShortcutAvatar({ id }: { readonly id: string }): ReactNode {
  const { appearance } = useMechAppearance(id);

  return <AgentAvatar seed={id} appearance={appearance} size="sm" />;
}

// Each shortcut needs its own admitted read, even when the agent is outside the current list page.
function ShortcutRead({
  id,
  data,
  update,
}: {
  readonly id: string;
  readonly data: ConsoleData;
  readonly update: (id: string, shortcut: Shortcut | undefined) => void;
}): ReactNode {
  const request = useMemo(() => data.reads.agent(id), [data, id]);
  const state = useManagedAgent(data, request);
  const { forget } = useNavigationPreferences();
  const isRemoved =
    (state.kind === 'failed' && !canRetainResult(state.problem)) ||
    (state.kind === 'ready' && typeof state.value.archivedAt === 'string');
  const label = state.kind === 'ready' ? state.value.name : state.kind === 'failed' ? 'Agent unavailable' : undefined;

  useLayoutEffect(() => {
    if (isRemoved) {
      if (!data.readHealth().isRevoked) {
        forget(id);
      }

      return;
    }

    if (label === undefined) {
      return;
    }

    update(id, { owner: data, label });

    return () => update(id, undefined);
  }, [id, data, label, isRemoved, forget, update]);

  return null;
}
