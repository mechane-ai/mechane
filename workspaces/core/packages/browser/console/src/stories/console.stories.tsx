import { AgentAvatar, Subheading } from '@mechane-ai/elements';
import { Toaster } from '@mechane-ai/elements/feedback';
import {
  Navigation,
  NavigationLink,
  NavigationSection,
  Workbench,
  WorkbenchFooter,
  WorkbenchPage,
  WorkbenchScroll,
  WorkspacePage,
} from '@mechane-ai/elements/layout';
import {
  ConsoleShell,
  ConversationPlaceholder,
  DeploymentForm,
  DeploymentList,
  DeploymentRunList,
  ManagedEvidenceDetails,
  ManagedEvidenceRecord,
  ManagedAgentList,
  ManagedListPlaceholder,
  ManagedSessionList,
  RoutineForm,
  RoutineList,
  SessionComposer,
  SessionStatus,
  SessionTranscript,
} from '@mechane/console-views';
import type { DeploymentItem } from '@mechane/console-views';
import { ConsoleSessionEvidenceArtifact, Routine, WorkspaceList } from '@mechane/protocol';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Schema } from 'effect';
import { Bot, Settings } from 'lucide-react';
import { useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { ResourceView } from '../resource.tsx';
import { ArchiveManagedResource } from '../screens/archive-managed-resource.tsx';
import { RevokeSharing } from '../screens/sharing-grants.tsx';

const meta = {
  title: 'Screens/Console',
  tags: ['!supported'],
  component: ConsoleShell,
  subcomponents: { ManagedAgentList, ManagedSessionList, SessionTranscript, SessionComposer },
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
}: {
  readonly children: ReactNode;
  readonly shouldFocus?: boolean;
}): ReactNode {
  const [workspaceId, setWorkspaceId] = useState<string>(
    workspaceList.workspaces[1]?.id ?? workspaceList.workspaces[0].id,
  );

  return (
    <ConsoleShell
      workspaceId={workspaceId}
      workspaces={workspaceList.workspaces}
      onWorkspace={setWorkspaceId}
      shouldFocus={shouldFocus}
      homeLink={
        <Navigation>
          <NavigationSection label="Overview">
            <NavigationLink href="#agents" icon={<Bot size={16} />} isSelected>
              Agents
            </NavigationLink>
          </NavigationSection>
          <NavigationSection label="Pinned">
            <NavigationLink href="#scout" icon={<AgentAvatar seed={scout.id} />}>
              {scout.name}
            </NavigationLink>
          </NavigationSection>
          <NavigationSection label="Recent">
            {agents.slice(1).map((agent) => (
              <NavigationLink key={agent.id} href={`#${agent.id}`} icon={<AgentAvatar seed={agent.id} />}>
                {agent.name}
              </NavigationLink>
            ))}
          </NavigationSection>
        </Navigation>
      }
      accountLink={
        <NavigationLink href="#settings" icon={<Settings size={16} />} aria-label="Settings for Jordan Lee">
          Jordan Lee
        </NavigationLink>
      }
    >
      {children}
      <Toaster />
    </ConsoleShell>
  );
}

function DirectoryStory({ isEmpty = false }: { readonly isEmpty?: boolean }): ReactNode {
  return (
    <StoryShell>
      <WorkspacePage
        title="Agents"
        body={{
          kind: 'single',
          bleed: 'full',
          surface: (
            <Workbench>
              <WorkbenchScroll label="Agents">
                <ManagedAgentList
                  query={{
                    mode: 'local',
                    search: (agent) => [agent.name, agent.id, agent.model].join(' '),
                    filters: [{ id: 'model', label: 'Model', value: (agent) => agent.model }],
                  }}
                  agents={isEmpty ? [] : agents}
                  href={(id) => `#${id}`}
                  onOpen={() => undefined}
                />
              </WorkbenchScroll>
            </Workbench>
          ),
        }}
      />
    </StoryShell>
  );
}

export const Agents: Story = { render: () => <DirectoryStory /> };

export const Empty: Story = { render: () => <DirectoryStory isEmpty /> };

export const Loading: Story = {
  render: () => (
    <StoryShell>
      <ResourceView
        state={{ kind: 'pending' }}
        label="Loading agents"
        placeholder={<ManagedListPlaceholder kind="agents" />}
      >
        {() => null}
      </ResourceView>
    </StoryShell>
  ),
};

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

function SessionStory(): ReactNode {
  const [draft, setDraft] = useState('');
  const [events, setEvents] = useState(reviewEvents);

  return (
    <StoryShell>
      <WorkbenchPage title={releaseReview.title} header={<SessionStatus status={releaseReview.status} />}>
        <SessionTranscript events={events} agentName={scout.name} reader={{ id: 'story-release-review' }} />
        <WorkbenchFooter>
          <SessionComposer
            value={draft}
            onChange={setDraft}
            isPending={false}
            onSend={() => {
              if (draft.trim() === '') {
                return;
              }

              setEvents([
                ...events,
                {
                  ...eventFields,
                  id: `sevt_draft_${events.length}`,
                  type: 'user.message',
                  text: draft,
                  processedAt: null,
                },
              ]);
              setDraft('');
            }}
          />
        </WorkbenchFooter>
      </WorkbenchPage>
    </StoryShell>
  );
}

export const Sessions: Story = {
  render: () => (
    <StoryShell>
      <WorkspacePage
        title={scout.name}
        body={{
          kind: 'single',
          bleed: 'full',
          surface: (
            <Workbench>
              <WorkbenchScroll label="Sessions">
                <ManagedSessionList
                  query={{
                    mode: 'local',
                    search: (session) => [session.title, session.id].join(' '),
                    filters: [{ id: 'status', label: 'Status', value: (session) => session.status }],
                  }}
                  sessions={[dependencyUpdate, releaseReview]}
                  activeSessionId={dependencyUpdate.id}
                  href={(id) => `#${id}`}
                  onOpen={() => undefined}
                />
              </WorkbenchScroll>
            </Workbench>
          ),
        }}
      />
    </StoryShell>
  ),
};

export const SessionConversation: Story = { render: () => <SessionStory /> };

export const SessionLoading: Story = {
  render: () => (
    <StoryShell>
      <ResourceView state={{ kind: 'pending' }} label="Loading session" placeholder={<ConversationPlaceholder />}>
        {() => null}
      </ResourceView>
    </StoryShell>
  ),
};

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

  return (
    <StoryShell>
      <WorkspacePage
        title="Repository scout"
        body={{
          kind: 'single',
          bleed: 'full',
          surface: (
            <Workbench header={<Subheading>{isCreating ? 'New routine' : 'Routines'}</Subheading>}>
              <WorkbenchScroll label="Routines" bleed="inset">
                {isCreating ? (
                  <>
                    <RoutineForm
                      sessionId={previewRoutine.sessionId}
                      sessionPicker={null}
                      isPending={false}
                      error={undefined}
                      onCreate={(draft) => setPrepared(draft.instructions)}
                      onCancel={() => undefined}
                    />
                    {prepared === undefined ? null : <output>{prepared}</output>}
                  </>
                ) : (
                  <RoutineList
                    routines={[routine]}
                    pending={undefined}
                    sessionHref={() => '#target-session'}
                    onRun={() => undefined}
                    onPause={() => setRoutine({ ...routine, isPaused: !routine.isPaused })}
                  />
                )}
              </WorkbenchScroll>
            </Workbench>
          ),
        }}
      />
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

  return (
    <StoryShell>
      <WorkspacePage
        title="Deployments"
        body={{
          kind: 'single',
          bleed: 'inset',
          surface: (
            <DeploymentList
              deployments={items}
              pending={undefined}
              selectedRunsDeploymentId={selectedRunsId}
              agentHref={(id) => `#${id}`}
              agentName={(id) => agents.find((agent) => agent.id === id)?.name}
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
                  sessionHref={(_agentId, sessionId) => `#${sessionId}`}
                />
              )}
            />
          ),
        }}
      />
    </StoryShell>
  );
}

function DeploymentCreationStory(): ReactNode {
  const [prepared, setPrepared] = useState<string>();

  return (
    <StoryShell>
      <WorkspacePage
        title="New deployment"
        body={{
          kind: 'single',
          bleed: 'inset',
          surface: (
            <>
              <DeploymentForm
                agentId={scout.id}
                environmentId="env_primary"
                environmentPicker={null}
                isPending={false}
                error={undefined}
                onCreate={(draft) => setPrepared(draft.name)}
                onCancel={() => undefined}
              />
              {prepared === undefined ? null : <output>{prepared}</output>}
            </>
          ),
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
    <StoryShell>
      <ManagedEvidenceRecord
        kind={failedCapture.kind}
        backHref="#evidence"
        evidenceLink={`https://example.test/evidence/${failedCapture.artifactId}`}
      >
        <ManagedEvidenceDetails
          artifact={failedCapture}
          contentSrc=""
          mediaAttempt={0}
          onMediaError={() => undefined}
          onRetryMedia={() => undefined}
        />
      </ManagedEvidenceRecord>
    </StoryShell>
  ),
};

const WRITE_DELAY_MS = 500;

function ConfirmedWritesStory(): ReactNode {
  const [archiveAttempts, setArchiveAttempts] = useState(0);
  const [revokeAttempts, setRevokeAttempts] = useState(0);

  return (
    <StoryShell>
      <WorkspacePage
        title="Agent settings"
        body={{
          kind: 'single',
          surface: (
            <>
              <ArchiveManagedResource
                kind="agent"
                name={scout.name}
                archive={async () => {
                  setArchiveAttempts((previous) => previous + 1);
                  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS));

                  if (archiveAttempts === 0) {
                    throw new Error('Synthetic transport failure');
                  }
                }}
              />
              <RevokeSharing
                agentId={scout.id}
                revoke={async () => {
                  setRevokeAttempts((previous) => previous + 1);
                  await new Promise((resolve) => setTimeout(resolve, WRITE_DELAY_MS));

                  if (revokeAttempts === 0) {
                    throw new Error('Synthetic transport failure');
                  }
                }}
              />
              <output>Archive attempts {archiveAttempts}</output>
              <output>Revoke attempts {revokeAttempts}</output>
            </>
          ),
        }}
      />
    </StoryShell>
  );
}

export const ConfirmedWrites: Story = { render: () => <ConfirmedWritesStory /> };
