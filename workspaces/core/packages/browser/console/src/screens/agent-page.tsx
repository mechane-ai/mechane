import type { PageRead } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';
import type { PageActions, SingleBody } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import { useRouter } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { managedDestination } from '../managed-navigation.ts';
import type { ConsoleNavigation } from '../types.ts';

type AgentSection = 'sessions' | 'deployments' | 'routines';
type AgentPageProps<Data> = Pick<ConsoleNavigation, 'navigate'> & {
  readonly agent: ManagedAgent;
  readonly data: ConsoleData;
  readonly section: AgentSection;
  readonly read?: PageRead<Data>;
  readonly actions?: PageActions;
  readonly body: SingleBody<Data>;
};

export function AgentPage<Data = void>({
  agent,
  data,
  section,
  read,
  actions,
  body,
  navigate,
}: AgentPageProps<Data>): ReactNode {
  const router = useRouter();
  const workspace = data.workspace.id;
  const sessions = { workspace, agent: agent.id };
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
      title={agent.name || agent.id}
      read={read}
      retryLabel={read?.data === undefined ? 'Try again' : 'Retry refresh'}
      back={{
        label: 'Back to agents',
        href: router.buildLocation({ to: '/', search: { workspace } }).publicHref,
        onBack: () => navigate({ workspace }),
      }}
      status={typeof agent.archivedAt === 'string' ? { label: 'Archived', tone: 'neutral' } : null}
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
