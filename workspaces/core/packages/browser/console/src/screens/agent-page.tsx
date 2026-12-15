import type { PageRead, ReadState } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';
import type { PageActions, SingleBody } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { managedDestination } from '../managed-navigation.ts';
import { useInitialPageRead } from '../resource.tsx';
import type { ConsoleNavigation } from '../types.ts';

type AgentSection = 'sessions' | 'deployments' | 'routines';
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

export function AgentPage({
  agentId,
  agentRead,
  data,
  section,
  initialContent,
  actions,
  body,
  navigate,
}: AgentPageProps): ReactNode {
  const router = useRouter();
  const workspace = data.workspace.id;
  const sessions = { workspace, agent: agentId };
  const read = useInitialPageRead(agentRead, initialContent);
  const targets = {
    sessions,
    deployments: { ...sessions, view: 'deployments' },
    routines: { ...sessions, view: 'routines' },
  } as const;

  function tab(id: AgentSection, label: string) {
    return { id, label, href: router.buildLocation(managedDestination(targets[id])).publicHref };
  }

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
        tabs: [tab('sessions', 'Sessions'), tab('deployments', 'Deployments'), tab('routines', 'Routines')],
        onNavigate: (id) => navigate(targets[id]),
        body,
      }}
    />
  );
}
