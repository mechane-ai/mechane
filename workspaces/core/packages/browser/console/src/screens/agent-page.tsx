import type { PageRead, ReadState } from '@mechane-ai/elements/feedback';
import { readingSurface, RecordPage } from '@mechane-ai/elements/layout';
import type { PageActions, SingleBody } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import { MembershipRole } from '@mechane/protocol';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { managedDestination } from '../managed-navigation.ts';
import { useInitialPageRead } from '../resource.tsx';
import type { ConsoleLocation, ConsoleNavigation } from '../types.ts';

type AgentSection = 'sessions' | 'deployments' | 'routines' | 'programs';
export type AgentRoute = Pick<ConsoleNavigation, 'navigate'> & {
  readonly agentId: string;
  readonly agentRead: PageRead<ManagedAgent>;
};

type AgentPageProps = AgentRoute & {
  readonly data: ConsoleData;
  readonly section: AgentSection;
  readonly initialContent?: ReadState<unknown>;
  readonly actions?: PageActions;
  readonly body: SingleBody<ManagedAgent>;
};

export function AgentPage(props: AgentPageProps): ReactNode {
  const { agentId, agentRead, data, section, initialContent, actions, body, navigate } = props;
  const router = useRouter();
  const workspace = data.workspace.id;
  const sessions = { workspace, agent: agentId };
  const read = useInitialPageRead(agentRead, initialContent);
  const targets = {
    sessions,
    deployments: { ...sessions, view: 'deployments' },
    routines: { ...sessions, view: 'routines' },
    programs: { ...sessions, view: 'programs' },
  } as const;

  function tab(id: AgentSection, label: string) {
    return { id, label, href: router.buildLocation(managedDestination(targets[id])).publicHref };
  }

  const showPrograms = data.workspace.role === MembershipRole.Owner || section === 'programs';

  return (
    <RecordPage
      title={(agent) => agent.name || agent.id}
      read={read}
      retryLabel={read.data === undefined ? 'Try again' : 'Retry refresh'}
      back={{
        label: 'Agents',
        href: router.buildLocation({ to: '/', search: { workspace } }).publicHref,
        onBack: () => navigate({ workspace }),
      }}
      status={(agent) => (typeof agent.archivedAt === 'string' ? { label: 'Archived', tone: 'neutral' } : null)}
      actions={actions}
      body={{
        kind: 'route-tabs',
        label: 'Agent sections',
        selectedId: section,
        tabs: [
          tab('sessions', 'Sessions'),
          tab('deployments', 'Deployments'),
          tab('routines', 'Routines'),
          ...(showPrograms ? [tab('programs', 'Programs')] : []),
        ],
        onNavigate: (id) => navigate(targets[id]),
        body,
      }}
    />
  );
}

export function UnavailableAgent({
  view,
  ...route
}: AgentRoute & { readonly data: ConsoleData; readonly view: ConsoleLocation['view'] }): ReactNode {
  return (
    <AgentPage
      {...route}
      section={view === 'deployments' || view === 'routines' || view === 'programs' ? view : 'sessions'}
      body={{ kind: 'single', surface: readingSurface({ sections: [{ body: 'Agent unavailable' }] }) }}
    />
  );
}
