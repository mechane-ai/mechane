import { CollectionPage } from '@mechane-ai/elements/collections';
import { FieldPlaceholder, mapReadState, readAfter, toast } from '@mechane-ai/elements/feedback';
import { FormField } from '@mechane-ai/elements/forms';
import { readingSurface } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import {
  NewAgentDialog,
  NewEnvironmentDialog,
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
import type { AgentRoute } from './agent-page.tsx';
import { AgentRoutines } from './agent-routines.tsx';
import { useArchiveAction } from './archive-managed-resource.tsx';
import { AgentDeployments } from './managed-deployments.tsx';
import { ManagedSessionScreen } from './managed-session.tsx';
import { useComputerLink } from './session-computer.tsx';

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

function useEnvironmentCreation(data: ConsoleData, onSuccess?: () => void) {
  const [isOpen, setOpen] = useState(false);
  const isCurrent = useScreenLifetime();
  const action = { kind: 'local', label: 'Create environment', onAction: () => setOpen(true) } as const;
  const dialog = (
    <NewEnvironmentDialog
      recordKey={data.workspace.id}
      isOpen={isOpen}
      onOpenChange={setOpen}
      onSubmit={({ name, isInstalled }) =>
        submitManaged(async () => {
          const created = await data.managed.createEnvironment({ name: name.trim(), isInstalled });

          if (isCurrent()) {
            toast.success({ title: 'Environment created', description: created.id });
          }
        })
      }
      onSuccess={onSuccess}
    />
  );

  return { action, dialog };
}

function AgentDirectory({ data, location, navigate }: ManagedProps): ReactNode {
  const router = useRouter();
  const [isCreating, setCreating] = useState(false);
  const environment = useEnvironmentCreation(data);
  const request = useMemo(() => data.reads.agents(location.page ?? null, location), [data, location]);
  const agents = useManagedAgents(data, request);
  const workspace = data.workspace.id;
  const paging = useManagedPaging(location, workspace);
  const query = useListQuery('agents', location);
  const isCurrent = useScreenLifetime();
  const read = pageRead(agents, request.id);

  return (
    <>
      <CollectionPage
        title="Agents"
        actions={[
          environment.action,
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
            onOpen: (agent) => navigate({ workspace, agent }),
          }),
        }}
      />
      {environment.dialog}
      <NewAgentDialog
        recordKey={workspace}
        isOpen={isCreating}
        onOpenChange={setCreating}
        onSubmit={({ name, model, system }) =>
          submitManaged(async () => {
            const agent = await data.managed.createAgent({ name: name.trim(), model: model.trim(), system });

            if (isCurrent()) {
              navigate({ workspace, agent: agent.id });
            }
          })
        }
      />
    </>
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

  const route = { data, agentId, agentRead: pageRead(read, request.id), navigate, sessionHref };

  if (read.kind === 'failed') {
    // End child reads, commands and open editors when the parent can no longer admit its details.
    const section = location.view === 'deployments' || location.view === 'routines' ? location.view : 'sessions';

    return (
      <AgentPage
        {...route}
        section={section}
        body={{ kind: 'single', surface: readingSurface({ sections: [{ body: 'Agent unavailable' }] }) }}
      />
    );
  }

  if (location.view === 'deployments') {
    return <AgentDeployments {...route} initialPage={location.page ?? null} />;
  }

  if (location.view === 'routines') {
    return <AgentRoutines {...route} />;
  }

  return <AgentSessions {...route} location={location} />;
}

type AgentProps = AgentRoute & { readonly data: ConsoleData };

function AgentSessions(
  props: ManagedProps & AgentProps & { readonly sessionHref: (session: string) => string },
): ReactNode {
  const { data, agentId, agentRead, navigate, location, sessionHref } = props;
  const workspace = data.workspace.id;
  const agent = agentRead.data;
  const request = useMemo(
    () => data.reads.sessions(agentId, location.page ?? null, location),
    [data, agentId, location],
  );
  const computerLink = useComputerLink(workspace, agentId, location);
  const sessions = useManagedSessions(data, request);
  const attention = useAgentAttention(data, agentId);
  const paging = useManagedPaging(location, workspace);
  const query = useListQuery('sessions', location);
  const { pinned, togglePin } = useNavigationPreferences();
  const isPinned = pinned.includes(agentId);
  const [isCreating, setCreating] = useState(false);
  const archive = useArchiveAction('agent', agent?.name || agentId, () => data.managed.archiveAgent(agentId));
  const route = { data, navigate, agentId, agentRead };
  const read = pageRead(sessions, request.id);

  if (isCreating && agent?.archivedAt === null) {
    return <SessionCreation {...route} onCancel={() => setCreating(false)} />;
  }

  return (
    <AgentPage
      {...route}
      initialContent={read}
      section="sessions"
      actions={
        agent?.archivedAt === null
          ? [
              {
                kind: 'local',
                label: `${isPinned ? 'Unpin' : 'Pin'} ${agent.name}`,
                icon: isPinned ? <PinOff size={16} aria-hidden /> : <Pin size={16} aria-hidden />,
                presentation: 'icon',
                isPressed: isPinned,
                onAction: () => togglePin(agentId),
              },
            ]
          : []
      }
      body={{
        kind: 'single',
        tools:
          agent?.archivedAt === null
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
          computerLink,
          onOpen: (session) => navigate({ workspace, agent: agentId, session }),
          ...collectionPagination(paging.previous, paging.next(read.data?.next ?? null)),
        }),
      }}
    />
  );
}

function SessionCreation({
  data,
  agentId,
  agentRead,
  navigate,
  onCancel,
}: AgentProps & { readonly onCancel: () => void }): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const environment = useEnvironmentCreation(data, () => setPages([]));
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.managedEnvironments(cursor), [data, cursor]);
  const environments = useManagedEnvironments(data, request);
  const read = pageRead(environments, request.id);
  const isCurrent = useScreenLifetime();
  const next = read.data?.next ?? null;
  const isEmpty = read.data?.items.length === 0 && pages.length === 0 && next === null;

  return (
    <>
      <AgentPage
        data={data}
        navigate={navigate}
        agentId={agentId}
        section="sessions"
        agentRead={
          isEmpty
            ? { ...readAfter<unknown, ManagedAgent>(read, () => agentRead), resourceKey: agentRead.resourceKey }
            : agentRead
        }
        body={{
          kind: 'single',
          tools: isEmpty
            ? [
                { kind: 'local', label: 'Back to sessions', onAction: onCancel },
                { ...environment.action, emphasis: 'primary' },
              ]
            : [environment.action],
          surface: isEmpty
            ? readingSurface({
                sections: [{ heading: 'No environments available', body: 'Create an environment to start a session.' }],
              })
            : sessionFormSurface({
                recordKey: agentId,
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
                      agentId: agentId,
                      environmentId,
                      ...(title.trim().length > 0 ? { title: title.trim() } : {}),
                      ...(firstMessage.trim().length > 0 ? { firstMessage } : {}),
                    });

                    if (isCurrent()) {
                      navigate({ workspace: data.workspace.id, agent: agentId, session: session.id });
                    }
                  }),
              }),
        }}
      />
      {environment.dialog}
    </>
  );
}
