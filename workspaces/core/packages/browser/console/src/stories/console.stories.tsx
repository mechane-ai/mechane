import { AgentAvatar } from '@mechane-ai/elements';
import { CollectionPage, detailItems, detailsSurface } from '@mechane-ai/elements/collections';
import { viewportSurface } from '@mechane-ai/elements/content';
import { FormField } from '@mechane-ai/elements/forms';
import { WorkbenchPage, WorkspacePage, workbenchSurface } from '@mechane-ai/elements/layout';
import {
  ConsoleShell,
  DeploymentDetails,
  DeploymentRunList,
  ManagedEvidenceRecord,
  ProgramRecord,
  programListSurface,
  RoutineActions,
  SessionComposer,
  SessionTranscript,
  deploymentFormSurface,
  deploymentSurface,
  exoImportSurface,
  exoImportTitle,
  exoPairingSurface,
  exoPairingTitle,
  managedAgentSurface,
  managedSessionSurface,
  pendingConversationSurface,
  routineFormSurface,
  routineListSurface,
  sessionStatus,
} from '@mechane/console-views';
import type { DeploymentItem } from '@mechane/console-views';
import {
  ConsoleSessionEvidenceArtifact,
  EXO_WAKE_LONG_GRANT_DAYS,
  ExoSourceId,
  ExoWorkId,
  ExoAgentId,
  ExoPairPurpose,
  ProgramAccess,
  ProgramDetail,
  ProgramRunList,
  Routine,
  WorkspaceList,
} from '@mechane/protocol';
import type { ExoImportSettings } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId } from '@mechane/records';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Array, DateTime, Option, Schema } from 'effect';
import { Bot, CalendarClock, FileText, Plug, Settings } from 'lucide-react';
import { useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { useManagedWrite } from '../managed-command.ts';
import { useArchiveAction } from '../screens/archive-managed-resource.tsx';
import { sharingConfirmation } from '../screens/sharing-grants.tsx';

const meta = {
  title: 'Screens/Console',
  tags: ['!supported'],
  component: ConsoleShell,
  subcomponents: { SessionTranscript, SessionComposer },
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Supported Console compositions use the real shell and resource views with fixed synthetic records. The application supplies authorized data, route state, commands, and formatting. Use package stories for individual controls. These examples document visual states; they do not prove authentication or real API behavior.',
      },
    },
  },
} satisfies Meta;

export default meta;
type Story = StoryObj;

const workspaceList = Schema.decodeUnknownSync(WorkspaceList)({
  workspaces: [
    {
      id: '48cde045-0aaf-4c52-ae8e-faf1caa708e4',
      name: 'Personal workspace',
      kind: 'personal',
      role: 'owner',
      daily_allowance_micros: 10_000_000,
      created_at: '2026-10-15T12:00:00Z',
    },
    {
      id: 'dca2ed60-d0a3-45f0-bbd1-6c7baef01512',
      name: 'Engineering',
      kind: 'shared',
      role: 'member',
      daily_allowance_micros: 50_000_000,
      created_at: '2026-10-20T12:00:00Z',
    },
  ],
});

const scout = { id: 'agent_repository_scout', name: 'Repository scout', model: 'claude-sonnet-4-6', version: 1 };

const agents = [
  scout,
  { id: 'agent_daily_brief', name: 'Daily briefing', model: 'claude-sonnet-4-6', version: 3 },
  { id: 'agent_release', name: 'Release watcher', model: 'claude-sonnet-4-6', version: 2 },
];

function StoryShell({
  children,
  shouldFocus = false,
  initialWorkspaceId,
}: {
  readonly children: ReactNode;
  readonly shouldFocus?: boolean;
  readonly initialWorkspaceId?: string;
}): ReactNode {
  const [workspaceId, setWorkspaceId] = useState<string>(
    initialWorkspaceId ?? workspaceList.workspaces[1]?.id ?? workspaceList.workspaces[0].id,
  );

  return (
    <ConsoleShell
      workspaceId={workspaceId}
      workspaces={workspaceList.workspaces}
      onWorkspace={setWorkspaceId}
      shouldFocus={shouldFocus}
      homeHref="#agents"
      routeKey={workspaceId}
      groups={[
        {
          label: 'Overview',
          links: [
            { id: 'agents', label: 'Agents', href: '#agents', icon: <Bot size={16} aria-hidden />, isSelected: true },
            {
              id: 'deployments',
              label: 'Deployments',
              href: '#deployments',
              icon: <CalendarClock size={16} aria-hidden />,
            },
            { id: 'files', label: 'Files', href: '#files', icon: <FileText size={16} aria-hidden /> },
          ],
        },
        {
          label: 'Account',
          links: [
            { id: 'settings', label: 'Settings', href: '#settings', icon: <Settings size={16} aria-hidden /> },
            {
              id: 'connections',
              label: 'Personal connections',
              href: '#connections',
              icon: <Plug size={16} aria-hidden />,
            },
          ],
        },
        {
          label: 'Pinned',
          links: [{ id: scout.id, label: scout.name, href: '#scout', icon: <AgentAvatar seed={scout.id} /> }],
        },
        {
          label: 'Recent',
          links: agents
            .slice(1)
            .map((agent) => ({
              id: agent.id,
              label: agent.name,
              href: `#${agent.id}`,
              icon: <AgentAvatar seed={agent.id} />,
            })),
        },
      ]}
    >
      {children}
    </ConsoleShell>
  );
}

const pairingTarget = {
  agentName: 'Personal assistant',
  agentId: ManagedAgentId.make('agent_household_planner'),
  sessionId: ManagedSessionId.make('sesn_renewals'),
  title: 'Subscription renewals',
  digest: `sha256:${'a'.repeat(64)}`,
};

function PairingStory({ purpose, isEmpty = false }: { readonly purpose: ExoPairPurpose; readonly isEmpty?: boolean }) {
  const workspace = workspaceList.workspaces[0];
  const isProgram = purpose === ExoPairPurpose.Program;
  const review = {
    purpose,
    workspace: 'jo',
    expiresAt: DateTime.makeUnsafe('2026-12-22T14:25:00Z'),
    grantDays: EXO_WAKE_LONG_GRANT_DAYS,
    ...(isProgram && {
      datasetId: 'custom:a92862ea-9e17-4926-b3fd-eb40084f428d',
      datasetName: 'Upcoming renewals',
      program: 'monthly-renewals',
    }),
    targets: isEmpty
      ? []
      : isProgram
        ? [{ ...pairingTarget, revision: 'acd0186e76da9b87fa7a9db89df1cf6a7ebdb784' }]
        : [
            pairingTarget,
            {
              ...pairingTarget,
              title: 'Annual review',
              sessionId: ManagedSessionId.make('sesn_review'),
              digest: `sha256:${'b'.repeat(64)}`,
            },
          ],
  } as const;

  return (
    <StoryShell initialWorkspaceId={workspace.id}>
      <WorkspacePage
        title={exoPairingTitle(review)}
        body={{
          kind: 'single',
          surface: exoPairingSurface({
            workspace: workspace.name,
            review,
            isDisabled: false,
            onApprove: async () => ({ status: 'ok' }),
            onReturn: () => undefined,
          }),
        }}
      />
    </StoryShell>
  );
}

export const ConnectProgram: Story = { render: () => <PairingStory purpose={ExoPairPurpose.Program} /> };
export const PaidAgentRuns: Story = { render: () => <PairingStory purpose={ExoPairPurpose.Sealed} /> };
export const NoEligibleSession: Story = { render: () => <PairingStory purpose={ExoPairPurpose.Program} isEmpty /> };

type ImportExample = ExoImportSettings & {
  readonly name: string;
  readonly isInstalled?: boolean;
  readonly action?: 'install' | 'update' | 'renew';
};

function ImportReviewStory({ sources }: { readonly sources: readonly [ImportExample, ...ImportExample[]] }): ReactNode {
  const workspace = workspaceList.workspaces[0];
  const garminKey = useRef<HTMLInputElement>(null);
  const [installed, setInstalled] = useState<ReadonlySet<string>>(() => new Set());
  const items = Array.map(sources, (source, index) => ({
    ...source,
    sourceId: ExoSourceId.make(`c23e2864-026b-476a-a7cf-dfc0618ee6d${index}`),
    agentId: ExoAgentId.make(`d2385d47-f31f-4306-b1c1-f2d9126aab9${index}`),
    programDigest: `sha256:${'b'.repeat(64)}`,
    isInstalled: source.isInstalled ?? false,
    isRenewal: source.action === 'renew',
    ...(source.action === 'update' && { replacesWorkId: ExoWorkId.make('c23e2864-026b-476a-a7cf-dfc0618ee6d7') }),
  }));
  const review = {
    items,
    workspace: 'Personal',
    digest: `sha256:${'a'.repeat(64)}`,
    expiresAt: DateTime.makeUnsafe('2026-12-17T10:00:00Z'),
    grantDays: EXO_WAKE_LONG_GRANT_DAYS,
  } as const;

  return (
    <StoryShell initialWorkspaceId={workspace.id}>
      <WorkspacePage
        title={exoImportTitle(review)}
        body={{
          kind: 'single',
          surface: exoImportSurface({
            review,
            garminKey,
            workspace,
            installed,
            isDisabled: false,
            onReturn: () => undefined,
            onApprove: async () => {
              setInstalled(installed.size > 0 ? new Set() : new Set(items.map((item) => item.sourceId)));

              return { status: 'ok' };
            },
          }),
        }}
      />
    </StoryShell>
  );
}

export const ResumeGmailImports: Story = {
  render: () => (
    <ImportReviewStory
      sources={[
        { name: 'Receipts', sourceKind: 'gmail', historyMonths: Option.some(24), isInstalled: true },
        { name: 'Orders', sourceKind: 'gmail', historyMonths: Option.some(6), action: 'renew' },
        { name: 'Personal', sourceKind: 'gmail', historyMonths: Option.some(24) },
      ]}
    />
  ),
};

export const GoogleCalendarImports: Story = {
  render: () => (
    <ImportReviewStory
      sources={[{ name: 'Primary → Personal', sourceKind: 'google-calendar', historyMonths: Option.none() }]}
    />
  ),
};

export const FileLibrarian: Story = {
  render: () => (
    <ImportReviewStory
      sources={[{ name: 'Private receipts', sourceKind: 'file-library', historyMonths: Option.none() }]}
    />
  ),
};

export const GarminImports: Story = {
  render: () => (
    <ImportReviewStory
      sources={[
        {
          name: 'Rest',
          sourceKind: 'protected-stream',
          historyMonths: Option.none(),
          garmin: { schema: 'garmin.sleep.v1', fromDate: '2026-01-01', timeZone: 'America/Los_Angeles' },
          action: 'update',
        },
        {
          name: 'Workouts',
          sourceKind: 'protected-stream',
          historyMonths: Option.none(),
          garmin: {
            schema: 'garmin.activities.v1',
            fromDate: '2026-01-01',
            timeZone: 'America/Los_Angeles',
            ownerId: '123',
          },
        },
      ]}
    />
  ),
};

function DirectoryStory({
  isEmpty = false,
  isPending = false,
}: {
  readonly isEmpty?: boolean;
  readonly isPending?: boolean;
}): ReactNode {
  return (
    <StoryShell>
      <CollectionPage
        title="Agents"
        body={{
          kind: 'single',
          surface: managedAgentSurface({
            read: isPending
              ? { status: 'pending', resourceKey: 'agents' }
              : { status: 'ready', resourceKey: 'agents', data: isEmpty ? [] : agents },
            query: {
              mode: 'local',
              search: (agent) => [agent.name, agent.id, agent.model].join(' '),
              filters: [{ id: 'model', label: 'Model', value: (agent) => agent.model }],
            },
            href: (id) => `#${id}`,
            onOpen: () => undefined,
          }),
        }}
      />
    </StoryShell>
  );
}

export const Agents: Story = { render: () => <DirectoryStory /> };
export const Empty: Story = { render: () => <DirectoryStory isEmpty /> };
export const Loading: Story = { render: () => <DirectoryStory isPending /> };

const releaseReview = {
  id: 'ses_release_review',
  title: 'Review the release candidate',
  status: 'idle',
  updatedAt: '2026-11-02T12:00:04Z',
};

const dependencyUpdate = {
  id: 'ses_dependency_update',
  title: 'Update the test runner',
  status: 'running',
  updatedAt: '2026-11-02T12:02:00Z',
};

const eventFields = { threadId: null, toolName: null, permission: null, stopReason: null };
type SessionEvents = ComponentProps<typeof SessionTranscript>['events'];

const reviewEvents: SessionEvents = [
  {
    ...eventFields,
    id: 'sevt_user_review',
    type: 'user.message',
    processedAt: '2026-11-02T11:59:59Z',
    text: 'Review the release candidate and summarize the checks.',
  },
  {
    ...eventFields,
    id: 'sevt_run_checks',
    type: 'agent.tool_use',
    toolName: 'bash',
    processedAt: '2026-11-02T12:00:00Z',
    text: 'Run the release checks',
  },
  {
    ...eventFields,
    id: 'sevt_checks_complete',
    type: 'agent.tool_result',
    processedAt: '2026-11-02T12:00:02Z',
    text: '',
  },
  {
    ...eventFields,
    id: 'sevt_review_reply',
    type: 'agent.message',
    processedAt: '2026-11-02T12:00:04Z',
    text: 'The Console, protocol, and Worker checks passed. Run `mise run check:fast` to repeat them.',
  },
];

function SessionStory({ isPending = false }: { readonly isPending?: boolean }): ReactNode {
  const [draft, setDraft] = useState('');
  const [events, setEvents] = useState(reviewEvents);

  function send(): void {
    if (draft.trim() === '') {
      return;
    }

    setEvents([
      ...events,
      { ...eventFields, id: `sevt_draft_${events.length}`, type: 'user.message', text: draft, processedAt: null },
    ]);
    setDraft('');
  }

  return (
    <StoryShell>
      <WorkbenchPage
        title={releaseReview.title}
        status={sessionStatus({ status: releaseReview.status })}
        read={isPending ? { status: 'pending', resourceKey: releaseReview.id } : undefined}
        body={{
          kind: 'single',
          surface: isPending
            ? pendingConversationSurface()
            : workbenchSurface({
                surface: viewportSurface({
                  label: 'Session activity',
                  aspectRatio: 'fill',
                  render: () => (
                    <SessionTranscript
                      events={events}
                      agentName={scout.name}
                      reader={{ id: 'story-release-review' }}
                      composer={<SessionComposer value={draft} onChange={setDraft} isPending={false} onSend={send} />}
                    />
                  ),
                }),
              }),
        }}
      />
    </StoryShell>
  );
}

export const Sessions: Story = {
  render: () => (
    <StoryShell>
      <CollectionPage
        title={scout.name}
        body={{
          kind: 'single',
          surface: managedSessionSurface({
            read: { status: 'ready', resourceKey: scout.id, data: [dependencyUpdate, releaseReview] },
            query: {
              mode: 'local',
              search: (session) => [session.title, session.id].join(' '),
              filters: [{ id: 'status', label: 'Status', value: (session) => session.status }],
            },
            activeSessionId: dependencyUpdate.id,
            computerLink: (id) => ({ href: `#computer-${id}`, onNavigate: () => undefined }),
            href: (id) => `#${id}`,
            onOpen: () => undefined,
          }),
        }}
      />
    </StoryShell>
  ),
};

export const SessionConversation: Story = { render: () => <SessionStory /> };
export const SessionLoading: Story = { render: () => <SessionStory isPending /> };

const previewRoutine = Schema.decodeUnknownSync(Routine)({
  routine_id: 'deff134b-c2af-4ad5-8556-1831eadc26a7',
  workspace_id: workspaceList.workspaces[0].id,
  session_id: 'sesn_nightly_review',
  agent_id: scout.id,
  name: 'Review nightly report',
  instructions: 'Review the nightly report and record its findings.',
  interval_minutes: 30,
  paused: false,
  next_due_at: '2026-11-24T16:00:00Z',
  last_occurrence_id: 'a9bf338c-df1f-48f1-ac18-9313bdc8cc65',
  last_delivered_at: '2026-11-24T15:30:00Z',
});

function RoutineStory({ isCreating = false }: { readonly isCreating?: boolean }): ReactNode {
  const [routine, setRoutine] = useState(previewRoutine);
  const [prepared, setPrepared] = useState<string>();
  const [selectedId, setSelected] = useState<string>();

  if (isCreating) {
    return (
      <StoryShell>
        <WorkspacePage
          title="New routine"
          alert={prepared === undefined ? undefined : { title: 'Routine prepared', tone: 'neutral', message: prepared }}
          body={{
            kind: 'single',
            surface: routineFormSurface({
              recordKey: previewRoutine.routineId,
              sessionIds: [previewRoutine.sessionId],
              sessionPicker: () => (
                <FormField.Select
                  name="sessionId"
                  label="Target session"
                  items={[{ value: previewRoutine.sessionId, label: 'Preview session' }]}
                  required
                />
              ),
              onCreate: async (draft) => {
                setPrepared(draft.instructions);

                return { status: 'ok' };
              },
              onCancel: () => undefined,
            }),
          }}
        />
      </StoryShell>
    );
  }

  return (
    <StoryShell>
      <CollectionPage
        title="Routines"
        body={{
          kind: 'single',
          surface: routineListSurface({
            read: { status: 'ready', data: [routine] },
            sessionHref: () => '#target-session',
            onOpenSession: () => undefined,
            onSelect: setSelected,
          }),
        }}
      />
      {selectedId === routine.routineId && (
        <RoutineActions
          routine={routine}
          sessionHref="#target-session"
          onOpenSession={() => undefined}
          pending={undefined}
          onClose={() => setSelected(undefined)}
          onRun={() => undefined}
          onPause={() => setRoutine({ ...routine, isPaused: !routine.isPaused })}
        />
      )}
    </StoryShell>
  );
}

export const Routines: Story = { render: () => <RoutineStory /> };

export const RoutineCreation: Story = { render: () => <RoutineStory isCreating /> };

const previewDeployments: ReadonlyArray<DeploymentItem> = [
  {
    id: 'dep_weekday_briefing',
    name: 'Weekday repository briefing',
    description: 'Summarize open pull requests and failing checks every weekday morning.',
    agentId: scout.id,
    agentVersion: scout.version,
    environmentId: 'env_primary',
    status: 'active',
    pausedReason: null,
    schedule: {
      expression: '0 9 * * 1-5',
      timezone: 'America/Los_Angeles',
      lastRunAt: '2026-11-24T17:00:00Z',
      upcomingRunsAt: ['2026-11-25T17:00:00Z', '2026-11-26T17:00:00Z', '2026-11-27T17:00:00Z'],
    },
    budgetCents: '500',
    initialPrompt: 'Review open pull requests and summarize release blockers.',
    createdAt: '2026-11-01T16:00:00Z',
    updatedAt: '2026-11-24T17:00:00Z',
    archivedAt: null,
  },
  {
    id: 'dep_release_audit',
    name: 'Weekly release audit',
    description: 'Check release artifacts before Friday cut.',
    agentId: 'agent_release',
    agentVersion: 2,
    environmentId: 'env_primary',
    status: 'paused',
    pausedReason: { type: 'error', errorType: 'agent_archived_error' },
    schedule: { expression: '0 16 * * 5', timezone: 'UTC', lastRunAt: '2026-11-20T16:00:00Z', upcomingRunsAt: [] },
    budgetCents: null,
    initialPrompt: 'Audit the release candidate checklist.',
    createdAt: '2026-10-28T10:00:00Z',
    updatedAt: '2026-11-20T16:00:04Z',
    archivedAt: null,
  },
];

type PreviewDeploymentRuns = ComponentProps<typeof DeploymentRunList>['runs'];

const previewDeploymentRuns: PreviewDeploymentRuns = [
  {
    id: 'drun_scheduled_1',
    deploymentId: 'dep_weekday_briefing',
    agentId: scout.id,
    agentVersion: scout.version,
    triggerType: 'schedule',
    scheduledAt: '2026-11-24T17:00:00Z',
    sessionId: 'ses_briefing_tue',
    errorType: null,
    errorMessage: null,
    createdAt: '2026-11-24T17:00:01Z',
  },
  {
    id: 'drun_manual_1',
    deploymentId: 'dep_weekday_briefing',
    agentId: scout.id,
    agentVersion: scout.version,
    triggerType: 'manual',
    scheduledAt: null,
    sessionId: 'ses_briefing_manual',
    errorType: null,
    errorMessage: null,
    createdAt: '2026-11-23T21:14:00Z',
  },
];

function DeploymentsStory(): ReactNode {
  const [items, setItems] = useState(previewDeployments);
  const [selectedRunsId, setSelectedRunsId] = useState<string | undefined>('dep_weekday_briefing');
  const [selectedId, setSelectedId] = useState<string>();
  const selected = items.find((item) => item.id === selectedId);
  const agentName = (id: string) => agents.find((agent) => agent.id === id)?.name;

  return (
    <StoryShell>
      <CollectionPage
        title="Deployments"
        body={{
          kind: 'single',
          surface: deploymentSurface({
            read: { status: 'ready', resourceKey: 'deployments', data: items },
            agentName,
            onOpen: (deployment) => setSelectedId(deployment.id),
          }),
        }}
      />
      {selected !== undefined && (
        <DeploymentDetails
          deployment={selected}
          onClose={() => setSelectedId(undefined)}
          pending={undefined}
          selectedRunsDeploymentId={selectedRunsId}
          agentLink={(id) => ({ href: `#${id}`, onNavigate: () => undefined })}
          agentName={agentName}
          onRun={() => undefined}
          onEdit={() => undefined}
          onTogglePause={(deployment) => {
            setItems((current) =>
              current.map((item) =>
                item.id === deployment.id
                  ? {
                      ...item,
                      status: item.status === 'paused' ? 'active' : 'paused',
                      pausedReason: item.status === 'paused' ? null : { type: 'manual' },
                    }
                  : item,
              ),
            );
          }}
          onArchive={(deployment, close) => {
            setItems((current) =>
              current.map((item) =>
                item.id === deployment.id ? { ...item, archivedAt: '2026-11-25T18:00:00Z' } : item,
              ),
            );
            close();
          }}
          onToggleRuns={(deployment) => {
            setSelectedRunsId((current) => (current === deployment.id ? undefined : deployment.id));
          }}
          renderRuns={(deployment) => (
            <DeploymentRunList
              runs={deployment.id === 'dep_weekday_briefing' ? previewDeploymentRuns : []}
              sessionLink={(_agentId, sessionId) => ({ href: `#${sessionId}`, onNavigate: () => undefined })}
            />
          )}
        />
      )}
    </StoryShell>
  );
}

function DeploymentCreationStory(): ReactNode {
  const [prepared, setPrepared] = useState<string>();

  return (
    <StoryShell>
      <WorkspacePage
        title="New deployment"
        alert={
          prepared === undefined ? undefined : { title: 'Deployment prepared', tone: 'neutral', message: prepared }
        }
        body={{
          kind: 'single',
          surface: deploymentFormSurface({
            agentId: scout.id,
            environmentId: 'env_primary',
            environmentPicker: null,
            onCreate: async () => ({ status: 'ok' }),
            onSaved: setPrepared,
            onCancel: () => undefined,
          }),
        }}
      />
    </StoryShell>
  );
}

export const Deployments: Story = { render: () => <DeploymentsStory /> };

export const DeploymentCreation: Story = { render: () => <DeploymentCreationStory /> };

const failedCapture = Schema.decodeUnknownSync(ConsoleSessionEvidenceArtifact)({
  artifact_id: '74178d55-4d87-4bdd-b393-c7ae01bc8418',
  workspace_id: 'dca2ed60-d0a3-45f0-bbd1-6c7baef01512',
  mech_id: '323952ad-9e99-474e-8435-1bb27d4789ac',
  session_id: '6997bc0c-4589-43fe-a22b-58c0ef2bb49f',
  execution_id: 'screenshot-1',
  tool_call_id: 'call_screenshot',
  turn_id: null,
  kind: 'screenshot',
  status: 'failed',
  created_at: '2026-11-24T17:00:00Z',
  completed_at: '2026-11-24T17:00:01Z',
  descriptor: null,
  failure_reason: 'The page closed before the screenshot was stored.',
});

export const CaptureFailure: Story = {
  render: () => (
    <StoryShell shouldFocus>
      <ManagedEvidenceRecord
        read={{ status: 'ready', resourceKey: failedCapture.artifactId, data: failedCapture }}
        backHref="#evidence"
        evidenceLink={`https://example.test/evidence/${failedCapture.artifactId}`}
        contentSrc=""
        mediaAttempt={0}
        onMediaError={() => undefined}
        onRetryMedia={() => undefined}
      />
    </StoryShell>
  ),
};

const WRITE_DELAY_MS = 500;

function ConfirmedWritesStory(): ReactNode {
  const [archiveAttempts, setArchiveAttempts] = useState(0);
  const [revokeAttempts, setRevokeAttempts] = useState(0);
  const archive = useArchiveAction('agent', scout.name, async () => {
    setArchiveAttempts((previous) => previous + 1);
    await simulateWrite(archiveAttempts);
  });

  const revoke = useManagedWrite({
    success: 'Access revoked',
    run: async () => {
      setRevokeAttempts((previous) => previous + 1);
      await simulateWrite(revokeAttempts);
    },
  });

  return (
    <StoryShell>
      <WorkspacePage
        title="Settings"
        actions={[
          archive,
          {
            kind: 'mutate',
            label: 'Revoke access',
            onRun: revoke,
            consequence: 'destructive',
            confirm: sharingConfirmation(scout.id),
          },
        ]}
        body={{
          kind: 'single',
          surface: detailsSurface({
            fields: [
              detailItems.text('Agent', scout.name),
              detailItems.text('Archive attempts', archiveAttempts),
              detailItems.text('Revoke attempts', revokeAttempts),
            ],
          }),
        }}
      />
    </StoryShell>
  );
}

async function simulateWrite(attempts: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS));

  if (attempts === 0) {
    throw new Error('Synthetic transport failure');
  }
}

export const ConfirmedWrites: Story = { render: () => <ConfirmedWritesStory /> };

const earlier = {
  revision: 'acd0186e76da9b87fa7a9db89df1cf6a7ebdb784',
  parent_revision: null,
  created_at: '2026-12-15T16:00:00.000Z',
  digest: 'a'.repeat(64),
  tested: true,
};
const latest = {
  revision: 'cae54a6e3da78b32a4548243b4e54868fe3f2a20',
  parent_revision: earlier.revision,
  created_at: '2026-12-16T12:00:00.000Z',
  digest: 'b'.repeat(64),
  tested: false,
};

const previewRuns = Schema.decodeUnknownSync(ProgramRunList)({
  runs: [
    {
      run_id: '3a4d9b58-0241-4b4d-98b6-885d2f61a963',
      mode: 'live',
      batch_id: null,
      input_digest: 'f'.repeat(64),
      output: null,
      revision: earlier.revision,
      started_at: '2026-12-16T13:01:00.000Z',
      finished_at: '2026-12-16T13:01:00.086Z',
      error: null,
    },
    {
      run_id: '50313073-388c-4f92-b938-de341861d1f0',
      mode: 'test',
      batch_id: null,
      input_digest: 'd'.repeat(64),
      output: null,
      revision: latest.revision,
      started_at: '2026-12-16T13:00:00.000Z',
      finished_at: '2026-12-16T13:00:00.135Z',
      error: 'execution_failed',
    },
  ],
});

const previewAccess = Schema.decodeUnknownSync(ProgramAccess)({
  agent_id: scout.id,
  name: 'review-priority',
  authors: [
    { session_id: 'sesn_draft', activate: false },
    { session_id: 'sesn_release', activate: true },
  ],
  executions: [{ grant_id: '87378ffa-2219-4ec8-82c7-3e8f79ee183d', session_id: 'sesn_review' }],
});

function ProgramsStory(): ReactNode {
  const [selected, setSelected] = useState<string>();
  const [tab, setTab] = useState<ComponentProps<typeof ProgramRecord>['tab']>('source');
  const revision = selected === latest.revision ? latest : earlier;
  const data = Schema.decodeUnknownSync(ProgramDetail)({
    program: {
      agent_id: previewAccess.agentId,
      name: previewAccess.name,
      active_revision: earlier.revision,
      head_revision: latest.revision,
      updated_at: latest.created_at,
    },
    revision,
    history: [latest, earlier],
    source:
      revision === latest
        ? 'export default ({ changes }) => changes.map(change => change.priority);'
        : 'export default ({ changes }) => changes.filter(change => change.urgent);',
  });

  function link(id: string) {
    return {
      href: `#${id}`,
      onNavigate: () => {
        setTab('source');
        setSelected(id);
      },
    };
  }

  return (
    <StoryShell initialWorkspaceId={workspaceList.workspaces[0].id}>
      {selected === undefined ? (
        <CollectionPage
          title="Programs"
          body={{
            kind: 'single',
            surface: programListSurface({
              read: { status: 'ready', data: [data.program] },
              link: ({ revision }) => link(revision),
            }),
          }}
        />
      ) : (
        <ProgramRecord
          read={{ status: 'ready', data, resourceKey: selected }}
          back={{ label: 'Programs', href: '#programs', onBack: () => setSelected(undefined) }}
          tab={tab}
          onSelect={setTab}
          link={link}
          access={{ status: 'ready', data: previewAccess }}
          sessionHref={(session) => `#${session}`}
          onOpenSession={() => undefined}
          runs={{ status: 'ready', data: previewRuns.runs }}
        />
      )}
    </StoryShell>
  );
}

export const Programs: Story = { render: () => <ProgramsStory /> };
