import { Button, Muted, Row, Stack } from '@mechane-ai/elements';
import { FieldPlaceholder, toast } from '@mechane-ai/elements/feedback';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import { Workbench, WorkbenchScroll } from '@mechane-ai/elements/layout';
import { UnsafePageInset, UnsafePageLayout, UnsafePageSection, UnsafeToolbarAction } from '@mechane-ai/elements/unsafe';
import type { ConsoleData } from '@mechane/console-data';
import {
  DeploymentForm,
  DeploymentList,
  DeploymentListPlaceholder,
  DeploymentRunList,
  DeploymentRunsPlaceholder,
  SessionPagination,
} from '@mechane/console-views';
import type { DeploymentItem } from '@mechane/console-views';
import { useRouter } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useEffect, useId, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { managedDestination } from '../managed-navigation.ts';
import {
  useManagedAgents,
  useManagedDeploymentRuns,
  useManagedDeployments,
  useManagedEnvironments,
} from '../managed-reads.ts';
import { ResourceView } from '../resource.tsx';
import type { ResourceState } from '../resource.tsx';
import type { ConsoleLocation } from '../types.ts';

type PagedItems<Item> = { readonly items: ReadonlyArray<Item>; readonly next: string | null };
type SelectOption = { readonly value: string; readonly label: string };

type DeploymentEditor =
  | { readonly kind: 'closed' }
  | { readonly kind: 'create' }
  | { readonly kind: 'edit'; readonly deployment: DeploymentItem };

type DeploymentsContentProps = {
  readonly data: ConsoleData;
  readonly agentId?: string;
  readonly isIncludingArchived: boolean;
  readonly pages: ReadonlyArray<string>;
  readonly onPagesChange: (nextPages: ReadonlyArray<string>) => void;
  readonly editor: DeploymentEditor;
  readonly onEdit: (deployment: DeploymentItem) => void;
  readonly onCloseEditor: () => void;
  readonly agentHref?: (agentId: string) => string;
  readonly agentName?: ((agentId: string) => string | undefined) | undefined;
  readonly sessionHref: (agentId: string, sessionId: string) => string;
  readonly openSession: (agentId: string, sessionId: string) => void;
};

function editorTitle(editor: DeploymentEditor): string {
  switch (editor.kind) {
    case 'create':
      return 'New deployment';
    case 'edit':
      return `Edit ${editor.deployment.name}`;
    case 'closed':
      return 'Deployments';
  }
}

export function WorkspaceDeployments({
  data,
  location,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
}): ReactNode {
  const router = useRouter();
  const [editor, setEditor] = useState<DeploymentEditor>({ kind: 'closed' });
  const [isIncludingArchived, setIncludingArchived] = useState(false);
  const initialPage = location.page ?? null;
  const [pages, setPages] = useState<ReadonlyArray<string>>(() => (initialPage === null ? [] : [initialPage]));
  const workspace = data.workspace.id;
  const agentsRequest = useMemo(() => data.reads.agents(null), [data]);
  const agents = useManagedAgents(data, agentsRequest);

  const agentNames = useMemo(() => {
    const names = new Map<string, string>();

    if (agents.kind === 'ready') {
      for (const agent of agents.value.items) {
        if (agent.name.length > 0) {
          names.set(agent.id, agent.name);
        }
      }
    }

    return names;
  }, [agents]);

  function toggleArchived(): void {
    setIncludingArchived((current) => !current);
    setPages([]);
  }

  return (
    <UnsafePageLayout
      reason="Workspace deployments header exposes both an archived filter toggle and a create action"
      title={editorTitle(editor)}
      actions={
        editor.kind === 'closed' && (
          <>
            <UnsafeToolbarAction
              reason="Archived deployments toggle paired with create action in UnsafePageLayout header"
              onClick={toggleArchived}
            >
              {isIncludingArchived ? 'Hide archived' : 'Show archived'}
            </UnsafeToolbarAction>
            <UnsafeToolbarAction
              reason="Create deployment action paired with archived filter toggle in UnsafePageLayout header"
              icon={<Plus size={16} aria-hidden />}
              onClick={() => setEditor({ kind: 'create' })}
            >
              New deployment
            </UnsafeToolbarAction>
          </>
        )
      }
    >
      <Workbench>
        <WorkbenchScroll label="Deployments">
          <UnsafePageInset reason="Insets deployment list and editor form inside WorkbenchScroll">
            <DeploymentsContent
              data={data}
              isIncludingArchived={isIncludingArchived}
              pages={pages}
              onPagesChange={setPages}
              editor={editor}
              onEdit={(deployment) => setEditor({ kind: 'edit', deployment })}
              onCloseEditor={() => setEditor({ kind: 'closed' })}
              agentHref={(agentId) =>
                router.buildLocation(managedDestination({ workspace, agent: agentId })).publicHref
              }
              agentName={(agentId) => agentNames.get(agentId)}
              sessionHref={(agentId, sessionId) =>
                router.buildLocation(managedDestination({ workspace, agent: agentId, session: sessionId })).publicHref
              }
              openSession={(agentId, sessionId) => {
                void router.navigate(managedDestination({ workspace, agent: agentId, session: sessionId }));
              }}
            />
          </UnsafePageInset>
        </WorkbenchScroll>
      </Workbench>
    </UnsafePageLayout>
  );
}

export function AgentDeployments({
  data,
  agentId,
  agentName,
  initialPage = null,
  sessionHref,
}: {
  readonly data: ConsoleData;
  readonly agentId: string;
  readonly agentName?: string | undefined;
  readonly initialPage?: string | null;
  readonly sessionHref: (sessionId: string) => string;
}): ReactNode {
  const router = useRouter();
  const [editor, setEditor] = useState<DeploymentEditor>({ kind: 'closed' });
  const [isIncludingArchived, setIncludingArchived] = useState(false);
  const [pages, setPages] = useState<ReadonlyArray<string>>(() => (initialPage === null ? [] : [initialPage]));
  const workspace = data.workspace.id;
  const resolvedAgentName = agentName !== undefined && agentName.length > 0 ? agentName : undefined;

  function toggleArchived(): void {
    setIncludingArchived((current) => !current);
    setPages([]);
  }

  return (
    <Workbench>
      <WorkbenchScroll label="Deployments">
        <UnsafePageSection
          reason="Sub-view section inside AgentScreen ListPage workbench with archived toggle and create action"
          title={editorTitle(editor)}
          actions={
            editor.kind === 'closed' && (
              <Row>
                <Button onClick={toggleArchived}>{isIncludingArchived ? 'Hide archived' : 'Show archived'}</Button>
                <Button variant="solid" onClick={() => setEditor({ kind: 'create' })}>
                  New deployment
                </Button>
              </Row>
            )
          }
        >
          <UnsafePageInset reason="Insets agent deployment list and editor form inside UnsafePageSection">
            <DeploymentsContent
              data={data}
              agentId={agentId}
              isIncludingArchived={isIncludingArchived}
              pages={pages}
              onPagesChange={setPages}
              editor={editor}
              onEdit={(deployment) => setEditor({ kind: 'edit', deployment })}
              onCloseEditor={() => setEditor({ kind: 'closed' })}
              agentName={resolvedAgentName === undefined ? undefined : () => resolvedAgentName}
              sessionHref={(_runAgentId, sessionId) => sessionHref(sessionId)}
              openSession={(runAgentId, sessionId) => {
                void router.navigate(managedDestination({ workspace, agent: runAgentId, session: sessionId }));
              }}
            />
          </UnsafePageInset>
        </UnsafePageSection>
      </WorkbenchScroll>
    </Workbench>
  );
}

function DeploymentsContent({
  data,
  agentId,
  isIncludingArchived,
  pages,
  onPagesChange,
  editor,
  onEdit,
  onCloseEditor,
  agentHref,
  agentName,
  sessionHref,
  openSession,
}: DeploymentsContentProps): ReactNode {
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
    const editingDeployment = editor.kind === 'edit' ? editor.deployment : undefined;

    return (
      <DeploymentFormPanel
        key={editingDeployment?.id ?? 'create'}
        data={data}
        fixedAgentId={agentId}
        editingDeployment={editingDeployment}
        agentName={agentName}
        onCancel={onCloseEditor}
        onSaved={(savedName) => {
          if (editingDeployment === undefined) {
            onPagesChange([]);
          }

          onCloseEditor();
          toast.success({ title: editingDeployment === undefined ? 'Deployment created' : `Updated ${savedName}` });
        }}
      />
    );
  }

  return (
    <ResourceView state={deployments} label="Loading deployments" placeholder={<DeploymentListPlaceholder />}>
      {(page, notice) => {
        const nextCursor = page.next;

        return (
          <>
            {notice}
            <DeploymentList
              deployments={page.items}
              pending={command.pending}
              selectedRunsDeploymentId={selectedRunsId}
              agentHref={agentHref}
              agentName={agentName}
              onRun={handleRun}
              onEdit={onEdit}
              onTogglePause={handleTogglePause}
              onArchive={handleArchive}
              onToggleRuns={handleToggleRuns}
              renderRuns={(deployment) => (
                <DeploymentRunsPanel data={data} deploymentId={deployment.id} sessionHref={sessionHref} />
              )}
            />
            <SessionPagination
              onPrevious={pages.length > 0 ? () => onPagesChange(pages.slice(0, -1)) : undefined}
              onNext={nextCursor === null ? undefined : () => onPagesChange([...pages, nextCursor])}
            />
          </>
        );
      }}
    </ResourceView>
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
  fixedAgentId,
  editingDeployment,
  agentName,
  onSaved,
  onCancel,
}: {
  readonly data: ConsoleData;
  readonly fixedAgentId?: string | undefined;
  readonly editingDeployment?: DeploymentItem | undefined;
  readonly agentName?: ((agentId: string) => string | undefined) | undefined;
  readonly onSaved: (savedName: string) => void;
  readonly onCancel: () => void;
}): ReactNode {
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(editingDeployment?.agentId ?? null);

  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(
    editingDeployment?.environmentId ?? null,
  );

  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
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

  return (
    <DeploymentForm
      mode={editingDeployment === undefined ? 'create' : 'edit'}
      initial={initial}
      agentId={resolvedAgentId}
      agentPicker={
        fixedAgentId === undefined ? (
          <AgentPickerField
            data={data}
            selectedId={selectedAgentId}
            fallbackLabel={selectedAgentId === null ? undefined : agentName?.(selectedAgentId)}
            isPending={isPending}
            onSelect={setSelectedAgentId}
          />
        ) : undefined
      }
      environmentId={selectedEnvironmentId}
      environmentPicker={
        <EnvironmentPickerField
          data={data}
          selectedId={selectedEnvironmentId}
          isPending={isPending}
          onSelect={setSelectedEnvironmentId}
        />
      }
      isPending={isPending}
      error={command.error}
      onCancel={onCancel}
      onCreate={(draft) => {
        if (editingDeployment === undefined) {
          command.run(
            'create-deployment',
            () => data.managed.createDeployment({ ...draft, description: draft.description ?? null }),
            () => onSaved(draft.name),
          );

          return;
        }

        const shouldUpdatePrompt = draft.prompt.length > 0 && draft.prompt !== editingDeployment.initialPrompt;

        command.run(
          'update-deployment',
          () =>
            data.managed.updateDeployment(editingDeployment.id, {
              name: draft.name,
              description: draft.description ?? null,
              ...(draft.agentId === editingDeployment.agentId ? {} : { agentId: draft.agentId }),
              ...(draft.environmentId === editingDeployment.environmentId
                ? {}
                : { environmentId: draft.environmentId }),
              ...(shouldUpdatePrompt ? { prompt: draft.prompt } : {}),
              schedule: draft.schedule,
              budgetCents: draft.budgetCents,
            }),
          () => onSaved(draft.name),
        );
      }}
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
