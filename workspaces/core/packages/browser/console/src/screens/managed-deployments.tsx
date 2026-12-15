import { Muted, Stack } from '@mechane-ai/elements';
import { CollectionPage } from '@mechane-ai/elements/collections';
import { FieldPlaceholder, mapReadState, toast } from '@mechane-ai/elements/feedback';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import { WorkspacePage } from '@mechane-ai/elements/layout';
import type { PageActions } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedAgent } from '@mechane/console-data';
import {
  deploymentFormSurface,
  deploymentSurface,
  DeploymentDetails,
  DeploymentRunList,
  DeploymentRunsPlaceholder,
  SessionPagination,
} from '@mechane/console-views';
import type { DeploymentItem } from '@mechane/console-views';
import { useRouter } from '@tanstack/react-router';
import { Archive, Plus } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { submitManaged, useManagedCommand } from '../managed-command.ts';
import { managedDestination } from '../managed-navigation.ts';
import { collectionPagination } from '../managed-paging.ts';
import {
  useManagedAgents,
  useManagedDeploymentRuns,
  useManagedDeployments,
  useManagedEnvironments,
} from '../managed-reads.ts';
import { pageRead, ResourceView } from '../resource.tsx';
import type { ResourceState } from '../resource.tsx';
import type { ConsoleLocation, ConsoleNavigation } from '../types.ts';
import { AgentPage } from './agent-page.tsx';

type PagedItems<Item> = { readonly items: ReadonlyArray<Item>; readonly next: string | null };
type SelectOption = { readonly value: string; readonly label: string };

type DeploymentEditor =
  | { readonly kind: 'closed' }
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly deployment: DeploymentItem };

type AgentContext = Pick<ConsoleNavigation, 'navigate'> & { readonly agent: ManagedAgent };
type DeploymentContext = {
  readonly data: ConsoleData;
  readonly context?: AgentContext | undefined;
  readonly agentName: (id: string) => string | undefined;
  readonly sessionHref: (agentId: string, sessionId: string) => string;
  readonly initialPage: string | null;
};

export function WorkspaceDeployments({
  data,
  location,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
}): ReactNode {
  const router = useRouter();
  const workspace = data.workspace.id;
  const request = useMemo(() => data.reads.agents(null), [data]);
  const agents = useManagedAgents(data, request);
  const names =
    agents.kind === 'ready' ? new Map(agents.value.items.map((agent) => [agent.id, agent.name])) : undefined;

  return (
    <Deployments
      data={data}
      initialPage={location.page ?? null}
      agentName={(id) => names?.get(id) || undefined}
      sessionHref={(agent, session) =>
        router.buildLocation(managedDestination({ workspace, agent, session })).publicHref
      }
    />
  );
}

export function AgentDeployments({
  data,
  agent,
  navigate,
  initialPage,
  sessionHref,
}: AgentContext & {
  readonly data: ConsoleData;
  readonly initialPage: string | null;
  readonly sessionHref: (session: string) => string;
}): ReactNode {
  return (
    <Deployments
      data={data}
      initialPage={initialPage}
      context={{ agent, navigate }}
      agentName={() => agent.name || undefined}
      sessionHref={(_agent, session) => sessionHref(session)}
    />
  );
}

function Deployments({ data, context, initialPage, agentName, sessionHref }: DeploymentContext): ReactNode {
  const router = useRouter();
  const agentId = context?.agent.id;
  const workspace = data.workspace.id;
  const [pages, setPages] = useState<ReadonlyArray<string>>(() => (initialPage === null ? [] : [initialPage]));
  const [editor, setEditor] = useState<DeploymentEditor>({ kind: 'closed' });
  const [isIncludingArchived, setIncludingArchived] = useState(false);
  const [selectedId, setSelectedId] = useState<string>();
  const [focusId, setFocusId] = useState<string>();

  function openSession(agent: string, session: string): void {
    void router.navigate(managedDestination({ workspace, agent, session }));
  }
  const runToastId = useId();
  const [selectedRunsId, setSelectedRunsId] = useState<string>();

  useEffect(
    () => () => {
      toast.dismiss({ id: runToastId });
    },
    [runToastId],
  );

  const command = useManagedCommand({
    onError: (message) => toast.error({ title: 'Deployment action failed', description: message }),
  });

  const cursor = pages.at(-1) ?? null;

  const request = useMemo(
    () =>
      data.reads.deployments({
        ...(agentId === undefined ? {} : { agentId }),
        ...(isIncludingArchived ? { includeArchived: true } : {}),
        page: cursor,
      }),
    [data, agentId, isIncludingArchived, cursor],
  );

  const deployments = useManagedDeployments(data, request);

  function handleRun(deployment: DeploymentItem): void {
    command.run(
      `${deployment.id}:run`,
      () => data.managed.runDeploymentNow(deployment.id, deployment.agentId),
      (run) => {
        setSelectedRunsId(deployment.id);

        if (typeof run.sessionId === 'string') {
          const runSessionId = run.sessionId;

          toast.success({
            id: runToastId,
            title: `Started run for ${deployment.name}`,
            description: `Session ${runSessionId}`,
            action: { label: 'Open session', onClick: () => openSession(run.agentId, runSessionId) },
          });
        } else if (typeof run.errorType === 'string') {
          toast.error({ title: `Run failed for ${deployment.name}`, description: run.errorMessage ?? run.errorType });
        } else {
          toast.success({ title: `Started run for ${deployment.name}` });
        }
      },
    );
  }

  function handleTogglePause(deployment: DeploymentItem): void {
    const isPaused = deployment.status === 'paused';

    command.run(
      `${deployment.id}:pause`,
      () => (isPaused ? data.managed.unpauseDeployment(deployment.id) : data.managed.pauseDeployment(deployment.id)),
      () => {
        toast.success({ title: isPaused ? `Unpaused ${deployment.name}` : `Paused ${deployment.name}` });
      },
    );
  }

  function handleArchive(deployment: DeploymentItem, close: () => void): void {
    command.run(
      `${deployment.id}:archive`,
      () => data.managed.archiveDeployment(deployment.id),
      () => {
        close();
        toast.success({ title: `Archived ${deployment.name}` });
      },
    );
  }

  function handleToggleRuns(deployment: DeploymentItem): void {
    setSelectedRunsId((current) => (current === deployment.id ? undefined : deployment.id));
  }

  if (editor.kind !== 'closed') {
    const editing = editor.kind === 'edit' ? editor.deployment : undefined;

    return (
      <DeploymentFormPanel
        key={editing?.id ?? 'create'}
        data={data}
        context={context}
        editingDeployment={editing}
        agentName={agentName}
        onCancel={() => setEditor({ kind: 'closed' })}
        onSaved={(name) => {
          if (editing === undefined) {
            setPages([]);
          }

          setEditor({ kind: 'closed' });
          toast.success({ title: editing === undefined ? 'Deployment created' : `Updated ${name}` });
        }}
      />
    );
  }
  const read = pageRead(deployments, request.id);
  const selected = read.data?.items.find((item) => item.id === selectedId);
  const next = read.data?.next ?? null;
  const actions: PageActions = [
    {
      kind: 'local',
      icon: <Archive size={16} aria-hidden />,
      presentation: 'icon',
      isPressed: isIncludingArchived,
      label: isIncludingArchived ? 'Hide archived' : 'Show archived',
      onAction: () => {
        setIncludingArchived(!isIncludingArchived);
        setPages([]);
      },
    },
    {
      kind: 'local',
      label: 'New deployment',
      emphasis: 'primary',
      icon: <Plus size={16} aria-hidden />,
      onAction: () => setEditor({ kind: 'create' }),
    },
  ];
  const body = {
    kind: 'single',
    surface: deploymentSurface({
      read: mapReadState(read, (page: NonNullable<typeof read.data>) => page.items),
      agentName: context === undefined ? agentName : undefined,
      focusRowId: focusId,
      onOpen: (item) => {
        setSelectedId(item.id);
        setFocusId(undefined);
      },
      ...collectionPagination(
        pages.length === 0 ? undefined : () => setPages(pages.slice(0, -1)),
        next === null ? undefined : () => setPages([...pages, next]),
      ),
    }),
  } as const;

  return (
    <>
      {context === undefined ? (
        <CollectionPage title="Deployments" body={body} actions={actions} />
      ) : (
        <AgentPage {...context} data={data} section="deployments" body={{ ...body, tools: actions }} />
      )}
      {selected !== undefined && (
        <DeploymentDetails
          deployment={selected}
          pending={command.pending}
          selectedRunsDeploymentId={selectedRunsId}
          agentHref={
            context === undefined
              ? (agent) => router.buildLocation(managedDestination({ workspace, agent })).publicHref
              : undefined
          }
          agentName={agentName}
          onRun={handleRun}
          onEdit={(deployment) => {
            setEditor({ kind: 'edit', deployment });
            setSelectedId(undefined);
          }}
          onClose={() => {
            setSelectedId(undefined);
            setFocusId(selected.id);
          }}
          onTogglePause={handleTogglePause}
          onArchive={handleArchive}
          onToggleRuns={handleToggleRuns}
          renderRuns={(deployment) => (
            <DeploymentRunsPanel data={data} deploymentId={deployment.id} sessionHref={sessionHref} />
          )}
        />
      )}
    </>
  );
}

function DeploymentRunsPanel({
  data,
  deploymentId,
  sessionHref,
}: {
  readonly data: ConsoleData;
  readonly deploymentId: string;
  readonly sessionHref: (agentId: string, sessionId: string) => string;
}): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.deploymentRuns(deploymentId, cursor), [data, deploymentId, cursor]);
  const runs = useManagedDeploymentRuns(data, request);

  return (
    <ResourceView state={runs} label="Loading deployment runs" placeholder={<DeploymentRunsPlaceholder />}>
      {(page, notice) => {
        const nextCursor = page.next;

        return (
          <Stack isCompact>
            {notice}
            <DeploymentRunList runs={page.items} sessionHref={sessionHref} />
            <SessionPagination
              onPrevious={pages.length > 0 ? () => setPages(pages.slice(0, -1)) : undefined}
              onNext={nextCursor === null ? undefined : () => setPages([...pages, nextCursor])}
            />
          </Stack>
        );
      }}
    </ResourceView>
  );
}

function DeploymentFormPanel({
  data,
  context,
  editingDeployment,
  agentName,
  onSaved,
  onCancel,
}: {
  readonly data: ConsoleData;
  readonly context: AgentContext | undefined;
  readonly editingDeployment?: DeploymentItem | undefined;
  readonly agentName?: ((agentId: string) => string | undefined) | undefined;
  readonly onSaved: (savedName: string) => void;
  readonly onCancel: () => void;
}): ReactNode {
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(editingDeployment?.agentId ?? null);

  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(
    editingDeployment?.environmentId ?? null,
  );

  const [isPending, setPending] = useState(false);
  const fixedAgentId = context?.agent.id;
  const resolvedAgentId = fixedAgentId ?? selectedAgentId;

  const initial =
    editingDeployment === undefined
      ? undefined
      : {
          name: editingDeployment.name,
          description: editingDeployment.description,
          prompt: editingDeployment.initialPrompt,
          schedule:
            editingDeployment.schedule === null
              ? null
              : { expression: editingDeployment.schedule.expression, timezone: editingDeployment.schedule.timezone },
          budgetCents: editingDeployment.budgetCents,
        };

  const body = {
    kind: 'single',
    surface: deploymentFormSurface({
      mode: editingDeployment === undefined ? 'create' : 'edit',
      recordKey: editingDeployment?.id ?? 'create',
      initial,
      agentId: resolvedAgentId,
      agentPicker:
        fixedAgentId === undefined ? (
          <AgentPickerField
            data={data}
            selectedId={selectedAgentId}
            fallbackLabel={selectedAgentId === null ? undefined : agentName?.(selectedAgentId)}
            isPending={isPending}
            onSelect={setSelectedAgentId}
          />
        ) : undefined,
      environmentId: selectedEnvironmentId,
      environmentPicker: (
        <EnvironmentPickerField
          data={data}
          selectedId={selectedEnvironmentId}
          isPending={isPending}
          onSelect={setSelectedEnvironmentId}
        />
      ),
      onLifecycleChange: (state) => setPending(state.isSubmitting),
      onCancel,
      onSaved,
      onCreate: (draft) => {
        if (editingDeployment === undefined) {
          return submitManaged(() =>
            data.managed.createDeployment({ ...draft, description: draft.description ?? null }),
          );
        }

        const shouldUpdatePrompt = draft.prompt.length > 0 && draft.prompt !== editingDeployment.initialPrompt;

        return submitManaged(() =>
          data.managed.updateDeployment(editingDeployment.id, {
            name: draft.name,
            description: draft.description ?? null,
            ...(draft.agentId === editingDeployment.agentId ? {} : { agentId: draft.agentId }),
            ...(draft.environmentId === editingDeployment.environmentId ? {} : { environmentId: draft.environmentId }),
            ...(shouldUpdatePrompt ? { prompt: draft.prompt } : {}),
            schedule: draft.schedule,
            budgetCents: draft.budgetCents,
          }),
        );
      },
    }),
  } as const;

  if (context !== undefined) {
    return <AgentPage {...context} data={data} section="deployments" body={body} />;
  }

  return (
    <WorkspacePage
      title={editingDeployment === undefined ? 'New deployment' : `Edit ${editingDeployment.name}`}
      body={body}
    />
  );
}

function AgentPickerField({
  data,
  selectedId,
  fallbackLabel,
  isPending,
  onSelect,
}: {
  readonly data: ConsoleData;
  readonly selectedId: string | null;
  readonly fallbackLabel?: string | undefined;
  readonly isPending: boolean;
  readonly onSelect: (agentId: string | null) => void;
}): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.agents(cursor), [data, cursor]);
  const agents = useManagedAgents(data, request);

  const available =
    agents.kind === 'ready' ? agents.value.items.filter((agent) => typeof agent.archivedAt !== 'string') : [];

  const pageOptions = available.map((agent) => ({
    value: agent.id,
    label: agent.name.length > 0 ? agent.name : agent.id,
  }));

  const hasSelectedOnPage = selectedId !== null && pageOptions.some((option) => option.value === selectedId);

  const options =
    selectedId !== null && !hasSelectedOnPage
      ? [{ value: selectedId, label: fallbackLabel ?? selectedId }, ...pageOptions]
      : pageOptions;

  return (
    <PagedSelectField
      name="agentId"
      label="Agent"
      placeholder="Choose an agent"
      loadingLabel="Loading agents"
      emptyMessage="No active agents on this page."
      state={agents}
      options={options}
      selectedId={selectedId}
      pages={pages}
      isPending={isPending}
      onSelect={onSelect}
      onPagesChange={setPages}
    />
  );
}

function EnvironmentPickerField({
  data,
  selectedId,
  isPending,
  onSelect,
}: {
  readonly data: ConsoleData;
  readonly selectedId: string | null;
  readonly isPending: boolean;
  readonly onSelect: (environmentId: string | null) => void;
}): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.managedEnvironments(cursor), [data, cursor]);
  const environments = useManagedEnvironments(data, request);

  const available = environments.kind === 'ready' ? environments.value.items : [];

  const pageOptions = available.map((environment) => ({
    value: environment.id,
    label: environment.name.length > 0 ? environment.name : environment.id,
  }));

  const hasSelectedOnPage = selectedId !== null && pageOptions.some((option) => option.value === selectedId);

  const options =
    selectedId !== null && !hasSelectedOnPage
      ? [{ value: selectedId, label: selectedId }, ...pageOptions]
      : pageOptions;

  return (
    <PagedSelectField
      name="environmentId"
      label="Environment"
      placeholder="Choose an environment"
      loadingLabel="Loading environments"
      emptyMessage="No environments on this page."
      state={environments}
      options={options}
      selectedId={selectedId}
      pages={pages}
      isPending={isPending}
      onSelect={onSelect}
      onPagesChange={setPages}
    />
  );
}

function PagedSelectField<Item>({
  name,
  label,
  placeholder,
  loadingLabel,
  emptyMessage,
  state,
  options,
  selectedId,
  pages,
  isPending,
  onSelect,
  onPagesChange,
}: {
  readonly name: string;
  readonly label: string;
  readonly placeholder: string;
  readonly loadingLabel: string;
  readonly emptyMessage: string;
  readonly state: ResourceState<PagedItems<Item>>;
  readonly options: ReadonlyArray<SelectOption>;
  readonly selectedId: string | null;
  readonly pages: ReadonlyArray<string>;
  readonly isPending: boolean;
  readonly onSelect: (value: string | null) => void;
  readonly onPagesChange: (nextPages: ReadonlyArray<string>) => void;
}): ReactNode {
  const onPrevious = pages.length > 0 && !isPending ? () => onPagesChange(pages.slice(0, -1)) : undefined;
  const onlyOptionValue = options.length === 1 ? options[0]?.value : undefined;

  useEffect(() => {
    if (selectedId === null && onlyOptionValue !== undefined) {
      onSelect(onlyOptionValue);
    }
  }, [selectedId, onlyOptionValue, onSelect]);

  return (
    <ResourceView state={state} label={loadingLabel} placeholder={<FieldPlaceholder label={label} />}>
      {(page, notice) => {
        const nextCursor = page.next;
        const onNext = nextCursor === null || isPending ? undefined : () => onPagesChange([...pages, nextCursor]);

        return (
          <Stack isCompact>
            {notice}
            {options.length === 0 ? (
              <Muted>{emptyMessage}</Muted>
            ) : (
              <Field.Root name={name} disabled={isPending}>
                <Field.Label>{label}</Field.Label>
                <SelectControl
                  label={label}
                  placeholder={placeholder}
                  value={selectedId}
                  items={options}
                  onValueChange={onSelect}
                  disabled={isPending}
                  required
                />
              </Field.Root>
            )}
            <SessionPagination onPrevious={onPrevious} onNext={onNext} />
          </Stack>
        );
      }}
    </ResourceView>
  );
}
