import { Button, Status, TextButton } from '@mechane-ai/elements';
import { toast } from '@mechane-ai/elements/feedback';
import { FormStatus } from '@mechane-ai/elements/forms';
import { ReadingColumn, Workbench, WorkbenchFooter } from '@mechane-ai/elements/layout';
import { UnsafePageLayout, UnsafeSkeleton } from '@mechane-ai/elements/unsafe';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import {
  ConversationPlaceholder,
  SessionComposer,
  SessionPagination,
  SessionStatus,
  SessionThreadPicker,
  SessionTranscript,
} from '@mechane/console-views';
import { MembershipRole } from '@mechane/protocol';
import { useRouter } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useWorkspaceDrafts } from '../drafts.tsx';
import { useManagedCommand } from '../managed-command.ts';
import { managedDestination } from '../managed-navigation.ts';
import { useManagedPaging } from '../managed-paging.ts';
import { useManagedSession, useManagedThreads } from '../managed-reads.ts';
import { RouteLink, useReaderPosition } from '../navigation.tsx';
import { useAgentAttention, useManagedEvents } from '../reads.ts';
import { ResourceView } from '../resource.tsx';
import type { ConsoleNavigation } from '../types.ts';
import { ArchiveManagedResource } from './archive-managed-resource.tsx';
import { ExoWakeApproval } from './exo-wake-approval.tsx';
import { ExoWakeCredentials } from './exo-wake-credentials.tsx';
import { ManagedSessionEvidence } from './managed-evidence.tsx';
import { WakeReviewPair } from './wake-review-pair.tsx';

const interruptibleStatuses: ReadonlySet<ManagedSession['status']> = new Set(['running', 'rescheduling']);

type SessionScreenProps = ConsoleNavigation & {
  readonly agentId: string;
  readonly data: ConsoleData;
  readonly sessionId: string;
};

export function ManagedSessionScreen(props: SessionScreenProps): ReactNode {
  const { data, agentId, sessionId, navigate } = props;
  const workspace = data.workspace.id;
  const request = useMemo(() => data.reads.session(agentId, sessionId), [data, agentId, sessionId]);
  const read = useManagedSession(data, request);
  const session = read.kind === 'ready' ? read.value : undefined;

  if (props.location.isSessionEvidence === true) {
    return (
      <ManagedSessionEvidence
        data={data}
        read={read}
        agentId={agentId}
        sessionId={sessionId}
        location={props.location}
      />
    );
  }

  const agentName = session?.agentName ?? 'Agent';
  const wakeRequest = props.location.wakeRequest;
  const wakeReviewPair = props.location.wakeReviewPair;
  const isOwner = data.workspace.role === MembershipRole.Owner;
  const canReviewWake = wakeRequest !== undefined && isOwner;

  return (
    <UnsafePageLayout
      reason="Conversation workbench requires full-height PageLayout with back action and multi-control session header"
      title={session?.title ?? session?.agentName ?? 'Session'}
      leading={
        <Button
          variant="ghost"
          density="compact"
          aria-label={`Back to ${agentName} sessions`}
          onClick={() => navigate({ workspace, agent: agentId })}
        >
          <ArrowLeft size={16} aria-hidden />
          {agentName}
        </Button>
      }
      actions={session !== undefined && <SessionActions {...props} session={session} />}
    >
      <ResourceView state={read} label="Loading session" placeholder={<ConversationPlaceholder />}>
        {(value, notice) => (
          <>
            {notice}
            {canReviewWake && (
              <ExoWakeApproval
                key={wakeRequest}
                data={data}
                session={value}
                agentId={agentId}
                requestId={wakeRequest}
                close={() => navigate({ workspace, agent: agentId, session: sessionId })}
              />
            )}
            {wakeRequest !== undefined && !canReviewWake && (
              <ReadingColumn>
                <FormStatus status="error" message="A workspace owner must approve requests to wake this session." />
              </ReadingColumn>
            )}
            {wakeReviewPair !== undefined && isOwner && (
              <WakeReviewPair
                key={wakeReviewPair}
                data={data}
                session={value}
                pairId={wakeReviewPair}
                close={() => navigate({ workspace, agent: agentId, session: sessionId })}
              />
            )}
            {wakeReviewPair !== undefined && !isOwner && (
              <ReadingColumn>
                <FormStatus status="error" message="A workspace owner must pair a review client for this session." />
              </ReadingColumn>
            )}
            <SessionDetail {...props} session={value} />
          </>
        )}
      </ResourceView>
    </UnsafePageLayout>
  );
}

function SessionActions({
  data,
  agentId,
  sessionId,
  session,
  location,
  navigate,
}: SessionScreenProps & { readonly session: ManagedSession }): ReactNode {
  const workspace = data.workspace.id;
  const target = { agentId, sessionId };
  const attention = useAgentAttention(data, agentId);
  const activeSessionId = attention?.sessionId;
  const activeTitle = attention?.sessionTitle ?? undefined;
  const queueIndex = attention?.queuedSessionIds.indexOf(sessionId) ?? -1;
  const isHistoric = location.through !== undefined;
  const isArchived = typeof session.archivedAt === 'string';
  const isCurrentSession = location.thread === undefined && !isHistoric;
  const canManageWakeCredentials = isCurrentSession && data.workspace.role === MembershipRole.Owner;
  const canArchive = isCurrentSession && session.archivedAt === null && session.status === 'idle';
  const stop = useSessionStop(data, agentId, session);

  return (
    <>
      <RouteLink
        to="/workspaces/$workspaceId/agents/$agentId/sessions/$sessionId/evidence"
        params={{ workspaceId: workspace, agentId, sessionId }}
        state={{ sessionReaderOrigin: { selection: location, steps: 1 } }}
      >
        Evidence
      </RouteLink>
      {isHistoric && (
        <TextButton onClick={() => navigate({ workspace, agent: agentId, session: sessionId })}>
          Latest events
        </TextButton>
      )}
      {typeof activeSessionId === 'string' && activeSessionId !== sessionId && (
        <TextButton
          title={activeTitle === undefined ? undefined : `Currently working in: ${activeTitle}`}
          onClick={() => navigate({ workspace, agent: agentId, session: activeSessionId })}
        >
          Agent working in another session
        </TextButton>
      )}
      {canManageWakeCredentials && (
        <ExoWakeCredentials
          key={sessionId}
          data={data}
          sessionId={sessionId}
          isLive={!isArchived && session.status !== 'terminated'}
        />
      )}
      {canArchive && (
        <ArchiveManagedResource
          kind="session"
          name={session.title ?? sessionId}
          archive={() => data.managed.archiveSession(target)}
        />
      )}
      {isArchived ? (
        <Status>Archived</Status>
      ) : (
        <SessionStatus
          status={session.status}
          stopReason={stop?.stopReason}
          isExecuting={activeSessionId === sessionId}
          isWaiting={queueIndex >= 0}
          queuePosition={queueIndex >= 0 ? queueIndex + 1 : undefined}
        />
      )}
    </>
  );
}

function useSessionStop(data: ConsoleData, agentId: string, session: ManagedSession) {
  const latest = useMemo(() => data.reads.sessionStatus(agentId, session.id), [data, agentId, session.id]);
  const authority = useManagedEvents(data, latest);

  const status =
    authority.kind === 'ready' && authority.refresh.kind !== 'failed' ? authority.value.items[0] : undefined;

  return session.status === 'idle' && status?.type === 'session.status_idle' ? status : undefined;
}

function SessionDetail({
  data,
  agentId,
  sessionId,
  session,
  location,
  navigate,
}: SessionScreenProps & { readonly session: ManagedSession }): ReactNode {
  const router = useRouter();
  const workspace = data.workspace.id;
  const target = { agentId, sessionId };

  const command = useManagedCommand({
    onError: (message) => toast.error({ title: 'Session action failed', description: message }),
  });

  const draft = useWorkspaceDrafts();
  const paging = useManagedPaging(location, workspace);

  const request = useMemo(
    () =>
      data.reads.sessionEvents(
        { agentId, sessionId, threadId: location.thread ?? null },
        location.page ?? null,
        location.through,
      ),
    [data, agentId, sessionId, location.thread, location.page, location.through],
  );

  const reader = useReaderPosition(data.scope, request.id);
  const events = useManagedEvents(data, request);
  const [threadPages, setThreadPages] = useState<ReadonlyArray<string>>([]);
  const threadCursor = threadPages.at(-1) ?? null;

  const threadRequest = useMemo(
    () => data.reads.threads(agentId, sessionId, threadCursor),
    [data, agentId, sessionId, threadCursor],
  );

  const threads = useManagedThreads(data, threadRequest);
  const canSend = session.status !== 'terminated';
  const isPrimary = location.thread === undefined;
  const isHistoric = location.through !== undefined;
  const isArchived = typeof session.archivedAt === 'string';
  const canCompose = isPrimary && !isHistoric && !isArchived;

  const stop = useSessionStop(data, agentId, session);
  const awaiting = new Set(stop?.pendingEventIds);

  for (const event of events.kind === 'ready' ? events.value.items : []) {
    if (
      event.relatedEventId !== null &&
      (event.type === 'user.tool_confirmation' || event.type.endsWith('tool_result'))
    ) {
      awaiting.delete(event.relatedEventId);
    }
  }

  useEffect(() => {
    if (isHistoric || isArchived) {
      return;
    }

    const controller = new AbortController();

    // Losing the stream leaves the normal read observer responsible for polling and error notices.
    void data.managed.followEvents(request, controller.signal).catch(() => undefined);

    return () => controller.abort();
  }, [data, request, isHistoric, isArchived]);

  function selectThread(thread: string | undefined): void {
    navigate({ workspace, agent: agentId, session: sessionId, ...(thread === undefined ? {} : { thread }) });
  }

  return (
    <Workbench>
      <ResourceView
        state={threads}
        label="Loading session threads"
        placeholder={<UnsafeSkeleton reason="Reserves thread picker strip width while threads load" width={120} />}
      >
        {(page, notice) => (
          <>
            {notice}
            <SessionThreadPicker threads={page.items} threadId={location.thread} onSelect={selectThread} />
            <SessionPagination
              onPrevious={threadPages.length > 0 ? () => setThreadPages(threadPages.slice(0, -1)) : undefined}
              onNext={
                page.next === null
                  ? undefined
                  : () => {
                      if (page.next !== null) {
                        setThreadPages([...threadPages, page.next]);
                      }
                    }
              }
            />
          </>
        )}
      </ResourceView>
      <ResourceView state={events} label="Loading conversation" placeholder={<ConversationPlaceholder />}>
        {(page, notice) => (
          <>
            {notice}
            <SessionTranscript
              events={page.items.toReversed()}
              agentName={session.agentName}
              reader={reader}
              threadId={location.thread}
              onOpenThread={selectThread}
              eventHref={(eventId, through) =>
                new URL(
                  router.buildLocation(
                    managedDestination({ workspace, agent: agentId, session: sessionId, eventId, through }),
                  ).publicHref,
                  globalThis.location.origin,
                ).href
              }
              selectedEventId={location.eventId}
              pendingApprovalIds={isHistoric ? undefined : awaiting}
              confirmingEventId={command.pending}
              onConfirm={(id, allow) =>
                command.run(id, () =>
                  data.managed.confirmTool({ ...target, toolUseId: id, result: allow ? 'allow' : 'deny' }),
                )
              }
              controls={<SessionPagination onPrevious={paging.previous} onNext={paging.next(page.next)} />}
            />
          </>
        )}
      </ResourceView>
      {canCompose && (
        <WorkbenchFooter>
          <SessionComposer
            value={draft.message.text}
            onChange={draft.changeMessage}
            onSend={() => draft.sendMessage(canSend, ({ text }) => data.managed.sendMessage({ ...target, text }))}
            isPending={draft.message.submission?.isPending === true}
            isDisabled={!canSend}
            error={draft.message.submission?.error}
            onInterrupt={
              interruptibleStatuses.has(session.status)
                ? () => command.run('interrupt', () => data.managed.interrupt(target))
                : undefined
            }
            isInterruptPending={command.pending === 'interrupt'}
          />
        </WorkbenchFooter>
      )}
    </Workbench>
  );
}
