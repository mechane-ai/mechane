import { CollectionPage } from '@mechane-ai/elements/collections';
import { FieldPlaceholder, mapReadState } from '@mechane-ai/elements/feedback';
import { FormField } from '@mechane-ai/elements/forms';
import { readingSurface, WorkspacePage, WorkspacePagePlaceholder } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import {
  agentFormSurface,
  environmentFormSurface,
  managedAgentSurface,
  managedSessionSurface,
  sessionFormSurface,
} from '@mechane/console-views';
import { useRouter } from '@tanstack/react-router';
import { Pin, PinOff, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useListQuery } from '../list-query.ts';
import { submitManaged } from '../managed-command.ts';
import { managedDestination } from '../managed-navigation.ts';
import { collectionPagination, useManagedPaging } from '../managed-paging.ts';
import { useManagedAgent, useManagedAgents, useManagedEnvironments, useManagedSessions } from '../managed-reads.ts';
import { useNavigationPreferences } from '../navigation-preferences.tsx';
import { useAgentAttention } from '../reads.ts';
import { pageRead, ResourceView } from '../resource.tsx';
import type { ConsoleNavigation } from '../types.ts';
import { useScreenLifetime } from '../use-screen-lifetime.ts';
import { AgentPage } from './agent-page.tsx';
import { AgentRoutines } from './agent-routines.tsx';
import { useArchiveAction } from './archive-managed-resource.tsx';
import { AgentDeployments } from './managed-deployments.tsx';
import { ManagedSessionScreen } from './managed-session.tsx';

type ManagedProps = ConsoleNavigation & { readonly data: ConsoleData };

export function ManagedScreen(props: ManagedProps): ReactNode {
  if (props.location.agent === undefined) {
    return <AgentDirectory {...props} />;
  }

  if (props.location.session !== undefined) {
    return <ManagedSessionScreen {...props} agentId={props.location.agent} sessionId={props.location.session} />;
  }

  return <AgentScreen {...props} agentId={props.location.agent} />;
}

function AgentDirectory({ data, location, navigate }: ManagedProps): ReactNode {
  const router = useRouter();
  const [isCreating, setCreating] = useState(false);
  const request = useMemo(() => data.reads.agents(location.page ?? null, location), [data, location]);
  const agents = useManagedAgents(data, request);
  const workspace = data.workspace.id;
  const paging = useManagedPaging(location, workspace);
  const query = useListQuery('agents', location);
  const isCurrent = useScreenLifetime();

  function open(agent: string): void {
    navigate({ workspace, agent });
  }

  if (isCreating) {
    return (
      <WorkspacePage
        title="New agent"
        body={{
          kind: 'single',
          surface: agentFormSurface({
            recordKey: workspace,
            onCancel: () => setCreating(false),
            onSubmit: ({ name, model, system }) =>
              submitManaged(async () => {
                const agent = await data.managed.createAgent({ name: name.trim(), model: model.trim(), system });

                if (isCurrent()) {
                  open(agent.id);
                }
              }),
          }),
        }}
      />
    );
  }

  const read = pageRead(agents, request.id);

  return (
    <CollectionPage
      title="Agents"
      actions={[
        {
          kind: 'local',
          label: 'New agent',
          icon: <Plus size={16} aria-hidden />,
          emphasis: 'primary',
          onAction: () => setCreating(true),
        },
      ]}
      body={{
        kind: 'single',
        surface: managedAgentSurface({
          read: mapReadState(read, (page: NonNullable<typeof read.data>) => page.items),
          query,
          ...collectionPagination(paging.previous, paging.next(read.data?.next ?? null)),
          href: (id) => router.buildLocation(managedDestination({ workspace, agent: id })).publicHref,
          onOpen: open,
        }),
      }}
    />
  );
}

function AgentScreen({ data, agentId, location, navigate }: ManagedProps & { readonly agentId: string }): ReactNode {
  const router = useRouter();
  const request = useMemo(() => data.reads.agent(agentId), [data, agentId]);
  const read = useManagedAgent(data, request);
  const { visit, forget } = useNavigationPreferences();
  const workspace = data.workspace.id;
  const archivedAt = read.kind === 'ready' ? read.value.archivedAt : undefined;

  useEffect(() => {
    if (archivedAt === null) {
      visit(agentId);
    } else if (typeof archivedAt === 'string') {
      forget(agentId);
    }
  }, [archivedAt, agentId, visit, forget]);

  useEffect(() => {
    if (data.readRevocation(request) !== undefined) {
      forget(agentId);
    }
  }, [data, request, forget, agentId, read.kind]);

  function sessionHref(session: string): string {
    return router.buildLocation(managedDestination({ workspace, agent: agentId, session })).publicHref;
  }

  return (
    <ResourceView state={read} label="Loading agent" placeholder={<WorkspacePagePlaceholder />}>
      {(agent, notice) => {
        const props = { data, agent, navigate };

        return (
          <>
            {notice}
            {location.view === 'deployments' ? (
              <AgentDeployments {...props} initialPage={location.page ?? null} sessionHref={sessionHref} />
            ) : location.view === 'routines' ? (
              <AgentRoutines {...props} sessionHref={sessionHref} />
            ) : (
              <AgentSessions {...props} location={location} sessionHref={sessionHref} />
            )}
          </>
        );
      }}
    </ResourceView>
  );
}

type AgentProps = Pick<ManagedProps, 'data' | 'navigate'> & { readonly agent: ManagedAgent };

function AgentSessions({
  data,
  agent,
  navigate,
  location,
  sessionHref,
}: ManagedProps & AgentProps & { readonly sessionHref: (session: string) => string }): ReactNode {
  const workspace = data.workspace.id;
  const request = useMemo(
    () => data.reads.sessions(agent.id, location.page ?? null, location),
    [data, agent.id, location],
  );
  const sessions = useManagedSessions(data, request);
  const attention = useAgentAttention(data, agent.id);
  const paging = useManagedPaging(location, workspace);
  const query = useListQuery('sessions', location);
  const { pinned, togglePin } = useNavigationPreferences();
  const isPinned = pinned.includes(agent.id);
  const [isCreating, setCreating] = useState(false);
  const archive = useArchiveAction('agent', agent.name, () => data.managed.archiveAgent(agent.id));
  const read = pageRead(sessions, request.id);

  if (isCreating && agent.archivedAt === null) {
    return <SessionCreation data={data} navigate={navigate} agent={agent} onCancel={() => setCreating(false)} />;
  }

  return (
    <AgentPage
      data={data}
      navigate={navigate}
      agent={agent}
      section="sessions"
      actions={
        agent.archivedAt === null
          ? [
              {
                kind: 'local',
                label: `${isPinned ? 'Unpin' : 'Pin'} ${agent.name}`,
                icon: isPinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />,
                presentation: 'icon',
                isPressed: isPinned,
                onAction: () => togglePin(agent.id),
              },
            ]
          : []
      }
      body={{
        kind: 'single',
        tools:
          agent.archivedAt === null
            ? [
                archive,
                {
                  kind: 'local',
                  label: 'New session',
                  icon: <Plus size={16} aria-hidden />,
                  emphasis: 'primary',
                  onAction: () => setCreating(true),
                },
              ]
            : [],
        surface: managedSessionSurface({
          read: mapReadState(read, (page: NonNullable<typeof read.data>) => page.items),
          query,
          activeSessionId: attention?.sessionId,
          queuedSessionIds: attention?.queuedSessionIds,
          href: sessionHref,
          onOpen: (session) => navigate({ workspace, agent: agent.id, session }),
          ...collectionPagination(paging.previous, paging.next(read.data?.next ?? null)),
        }),
      }}
    />
  );
}

function SessionCreation({
  data,
  agent,
  navigate,
  onCancel,
}: AgentProps & { readonly onCancel: () => void }): ReactNode {
  const [isCreatingEnvironment, setCreatingEnvironment] = useState(false);
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.managedEnvironments(cursor), [data, cursor]);
  const environments = useManagedEnvironments(data, request);
  const read = pageRead(environments, request.id);
  const isCurrent = useScreenLifetime();
  const next = read.data?.next ?? null;
  const props = { data, navigate, agent, section: 'sessions' } as const;

  if (isCreatingEnvironment) {
    return (
      <AgentPage
        {...props}
        body={{
          kind: 'single',
          surface: environmentFormSurface({
            recordKey: agent.id,
            onCancel: () => setCreatingEnvironment(false),
            onSubmit: ({ name }) => submitManaged(() => data.managed.createEnvironment({ name: name.trim() })),
            onSuccess: () => {
              setPages([]);
              setCreatingEnvironment(false);
            },
          }),
        }}
      />
    );
  }

  if (read.data?.items.length === 0 && pages.length === 0 && next === null) {
    return (
      <AgentPage
        {...props}
        read={read}
        body={{
          kind: 'single',
          tools: [
            { kind: 'local', label: 'Back to sessions', onAction: onCancel },
            {
              kind: 'local',
              label: 'Create environment',
              emphasis: 'primary',
              onAction: () => setCreatingEnvironment(true),
            },
          ],
          surface: readingSurface({
            sections: [{ heading: 'No environments available', body: 'Create an environment to start a session.' }],
          }),
        }}
      />
    );
  }

  return (
    <AgentPage
      {...props}
      body={{
        kind: 'single',
        surface: sessionFormSurface({
          recordKey: agent.id,
          environments: read.data?.items ?? [],
          environmentPicker: (
            <ResourceView
              state={environments}
              label="Loading environments"
              placeholder={<FieldPlaceholder label="Environment" />}
            >
              {(page, notice) => (
                <>
                  {notice}
                  <FormField.Select
                    name="environmentId"
                    label="Environment"
                    required
                    placeholder="Choose an environment"
                    items={page.items.map((item) => ({ value: item.id, label: item.name || item.id }))}
                  />
                </>
              )}
            </ResourceView>
          ),
          isDisabled: read.data === undefined,
          previous: pages.length > 0 ? () => setPages(pages.slice(0, -1)) : undefined,
          next: next === null ? undefined : () => setPages([...pages, next]),
          onCancel,
          onSubmit: ({ environmentId, title, firstMessage }) =>
            submitManaged(async () => {
              const session = await data.managed.createSession({
                agentId: agent.id,
                environmentId,
                ...(title.trim().length > 0 ? { title: title.trim() } : {}),
                ...(firstMessage.trim().length > 0 ? { firstMessage } : {}),
              });

              if (isCurrent()) {
                navigate({ workspace: data.workspace.id, agent: agent.id, session: session.id });
              }
            }),
        }),
      }}
    />
  );
}
