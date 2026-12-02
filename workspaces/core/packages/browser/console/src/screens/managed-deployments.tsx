import { Button, Row, Stack, TextLink } from '@mechane-ai/elements';
import { Notice, Skeleton } from '@mechane-ai/elements/feedback';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import {
  PageInset,
  PageLayout,
  PageSection,
  ToolbarAction,
  Workbench,
  WorkbenchScroll,
} from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { DeploymentForm, DeploymentList, DeploymentRunList, SessionPagination } from '@mechane/console-views';
import type { DeploymentItem } from '@mechane/console-views';
import { useRouter } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useMemo, useState } from 'react';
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
type FeedbackBanner = { readonly content: ReactNode; readonly isError: boolean };

type DeploymentsContentProps = {
  readonly data: ConsoleData;
  readonly agentId?: string;
  readonly initialPage?: string | null;
  readonly isCreating: boolean;
  readonly onStartCreate: () => void;
  readonly onFinishCreate: () => void;
  readonly agentHref?: (agentId: string) => string;
  readonly sessionHref: (agentId: string, sessionId: string) => string;
};

export function WorkspaceDeployments({
  data,
  location,
}: {
  readonly data: ConsoleData;
  readonly location: ConsoleLocation;
}): ReactNode {
  const router = useRouter();
  const [isCreating, setCreating] = useState(false);
  const workspace = data.workspace.id;

  return (
    <PageLayout
      title={isCreating ? 'New deployment' : 'Deployments'}
      actions={
        !isCreating && (
          <ToolbarAction icon={<Plus size={16} aria-hidden />} onClick={() => setCreating(true)}>
            New deployment
          </ToolbarAction>
        )
      }
    >
      <DeploymentsContent
        data={data}
        initialPage={location.page ?? null}
        isCreating={isCreating}
        onStartCreate={() => setCreating(true)}
        onFinishCreate={() => setCreating(false)}
        agentHref={(agentId) => router.buildLocation(managedDestination({ workspace, agent: agentId })).publicHref}
        sessionHref={(agentId, sessionId) =>
          router.buildLocation(managedDestination({ workspace, agent: agentId, session: sessionId })).publicHref
        }
      />
    </PageLayout>
  );
}

export function AgentDeployments({
  data,
  agentId,
  sessionHref,
}: {
  readonly data: ConsoleData;
  readonly agentId: string;
  readonly sessionHref: (sessionId: string) => string;
}): ReactNode {
  const [isCreating, setCreating] = useState(false);

  return (
    <DeploymentsContent
      data={data}
      agentId={agentId}
      isCreating={isCreating}
      onStartCreate={() => setCreating(true)}
      onFinishCreate={() => setCreating(false)}
      sessionHref={(_runAgentId, sessionId) => sessionHref(sessionId)}
    />
  );
}

function DeploymentsContent({
  data,
  agentId,
  initialPage = null,
  isCreating,
  onStartCreate,
  onFinishCreate,
  agentHref,
  sessionHref,
}: DeploymentsContentProps): ReactNode {
  const [isIncludingArchived, setIncludingArchived] = useState(false);
  const [pages, setPages] = useState<ReadonlyArray<string>>(() => (initialPage === null ? [] : [initialPage]));
  const [selectedRunsId, setSelectedRunsId] = useState<string>();
  const [feedback, setFeedback] = useState<FeedbackBanner>();
  const command = useManagedCommand();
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

  function toggleArchived(): void {
    setIncludingArchived((current) => !current);
    setPages([]);
  }

  function handleRun(deployment: DeploymentItem): void {
    setFeedback(undefined);
    command.run(
      `${deployment.id}:run`,
      () => data.managed.runDeploymentNow(deployment.id, deployment.agentId),
      (run) => {
        setSelectedRunsId(deployment.id);

        if (typeof run.sessionId === 'string') {
          const href = sessionHref(run.agentId, run.sessionId);

          setFeedback({
            content: (
              <>
                Started run for {deployment.name}. <TextLink href={href}>{`Open session (${run.sessionId})`}</TextLink>
              </>
            ),
            isError: false,
          });
        } else if (typeof run.errorType === 'string') {
          const detail = run.errorMessage ?? run.errorType;

          setFeedback({ content: `Run for ${deployment.name} failed (${run.errorType}): ${detail}`, isError: true });
        } else {
          setFeedback({ content: `Started run for ${deployment.name}.`, isError: false });
        }
      },
    );
  }

  function handleTogglePause(deployment: DeploymentItem): void {
    const isPaused = deployment.status === 'paused';

    setFeedback(undefined);
    command.run(
      `${deployment.id}:pause`,
      () => (isPaused ? data.managed.unpauseDeployment(deployment.id) : data.managed.pauseDeployment(deployment.id)),
      () => {
        setFeedback({
          content: isPaused ? `Unpaused ${deployment.name}.` : `Paused ${deployment.name}.`,
          isError: false,
        });
      },
    );
  }

  function handleArchive(deployment: DeploymentItem): void {
    setFeedback(undefined);
    command.run(
      `${deployment.id}:archive`,
      () => data.managed.archiveDeployment(deployment.id),
      () => {
        setFeedback({ content: `Archived ${deployment.name}.`, isError: false });
      },
    );
  }

  function handleToggleRuns(deployment: DeploymentItem): void {
    setSelectedRunsId((current) => (current === deployment.id ? undefined : deployment.id));
  }

  return (
    <Workbench>
      <WorkbenchScroll label="Deployments">
        {isCreating ? (
          <PageSection title="New deployment">
            <PageInset>
              <CreateDeploymentPanel
                data={data}
                fixedAgentId={agentId}
                onCancel={onFinishCreate}
                onCreated={() => {
                  setPages([]);
                  onFinishCreate();
                }}
              />
            </PageInset>
          </PageSection>
        ) : (
          <PageSection
            title="Deployments"
            actions={
              <Row>
                <Button onClick={toggleArchived}>{isIncludingArchived ? 'Hide archived' : 'Show archived'}</Button>
                <Button variant="solid" onClick={onStartCreate}>
                  New deployment
                </Button>
              </Row>
            }
          >
            {command.error !== undefined && <Notice hasError>{command.error}</Notice>}
            {feedback !== undefined && <Notice hasError={feedback.isError}>{feedback.content}</Notice>}
            <ResourceView state={deployments} label="Loading deployments" placeholder={<Skeleton width={176} />}>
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
                      onRun={handleRun}
                      onTogglePause={handleTogglePause}
                      onArchive={handleArchive}
                      onToggleRuns={handleToggleRuns}
                      renderRuns={(deployment) => (
                        <DeploymentRunsPanel data={data} deploymentId={deployment.id} sessionHref={sessionHref} />
                      )}
                    />
                    <SessionPagination
                      onPrevious={pages.length > 0 ? () => setPages(pages.slice(0, -1)) : undefined}
                      onNext={nextCursor === null ? undefined : () => setPages([...pages, nextCursor])}
                    />
                  </>
                );
              }}
            </ResourceView>
          </PageSection>
        )}
      </WorkbenchScroll>
    </Workbench>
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
    <ResourceView state={runs} label="Loading deployment runs" placeholder={<Skeleton width={176} />}>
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

function CreateDeploymentPanel({
  data,
  fixedAgentId,
  onCreated,
  onCancel,
}: {
  readonly data: ConsoleData;
  readonly fixedAgentId?: string | undefined;
  readonly onCreated: () => void;
  readonly onCancel: () => void;
}): ReactNode {
  const [selectedAgentId, setSelectedAgentId] = useState<string | null>(null);
  const [selectedEnvironmentId, setSelectedEnvironmentId] = useState<string | null>(null);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;
  const resolvedAgentId = fixedAgentId ?? selectedAgentId;

  return (
    <DeploymentForm
      agentId={resolvedAgentId}
      agentPicker={
        fixedAgentId === undefined ? (
          <AgentPickerField
            data={data}
            selectedId={selectedAgentId}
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
        command.run(
          'create-deployment',
          () => data.managed.createDeployment({ ...draft, description: draft.description ?? null }),
          onCreated,
        );
      }}
    />
  );
}

function AgentPickerField({
  data,
  selectedId,
  isPending,
  onSelect,
}: {
  readonly data: ConsoleData;
  readonly selectedId: string | null;
  readonly isPending: boolean;
  readonly onSelect: (agentId: string | null) => void;
}): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.agents(cursor), [data, cursor]);
  const agents = useManagedAgents(data, request);

  const available =
    agents.kind === 'ready' ? agents.value.items.filter((agent) => typeof agent.archivedAt !== 'string') : [];

  const resolvedId = available.some((agent) => agent.id === selectedId) ? selectedId : null;
  const options = available.map((agent) => ({ value: agent.id, label: agent.name.length > 0 ? agent.name : agent.id }));

  return (
    <PagedSelectField
      name="agentId"
      label="Agent"
      loadingLabel="Loading agents"
      emptyMessage="No active agents on this page."
      state={agents}
      options={options}
      selectedId={resolvedId}
      pages={pages}
      isPending={isPending}
      onSelect={onSelect}
      onPagesChange={(nextPages) => {
        setPages(nextPages);
        onSelect(null);
      }}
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
  const resolvedId = available.some((environment) => environment.id === selectedId) ? selectedId : null;

  const options = available.map((environment) => ({
    value: environment.id,
    label: environment.name.length > 0 ? environment.name : environment.id,
  }));

  return (
    <PagedSelectField
      name="environmentId"
      label="Environment"
      loadingLabel="Loading environments"
      emptyMessage="No environments on this page."
      state={environments}
      options={options}
      selectedId={resolvedId}
      pages={pages}
      isPending={isPending}
      onSelect={onSelect}
      onPagesChange={(nextPages) => {
        setPages(nextPages);
        onSelect(null);
      }}
    />
  );
}

function PagedSelectField<Item>({
  name,
  label,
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

  return (
    <ResourceView state={state} label={loadingLabel} placeholder={<Skeleton width={176} />}>
      {(page, notice) => {
        const nextCursor = page.next;
        const onNext = nextCursor === null || isPending ? undefined : () => onPagesChange([...pages, nextCursor]);

        return (
          <Stack isCompact>
            {notice}
            {options.length === 0 ? (
              <Notice>{emptyMessage}</Notice>
            ) : (
              <Field.Root name={name} disabled={isPending}>
                <Field.Label>{label}</Field.Label>
                <SelectControl
                  label={label}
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
