import { Stack, TextButton } from '@mechane-ai/elements';
import { viewportSurface } from '@mechane-ai/elements/content';
import { FieldPlaceholder, toast } from '@mechane-ai/elements/feedback';
import type { PageRead } from '@mechane-ai/elements/feedback';
import { FormStatus } from '@mechane-ai/elements/forms';
import { ReadingColumn, WorkbenchPage, workbenchSurface } from '@mechane-ai/elements/layout';
import type { PageActions, WorkbenchBack } from '@mechane-ai/elements/layout';
import type { ConsoleData, ManagedSession } from '@mechane/console-data';
import {
  pendingConversationSurface,
  SessionComposer,
  SessionPagination,
  sessionStatus,
  SessionThreadPicker,
  SessionTranscript,
} from '@mechane/console-views';
import { MembershipRole } from '@mechane/protocol';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useWorkspaceDrafts } from '../drafts.tsx';
import { useManagedCommand } from '../managed-command.ts';
import { managedDestination } from '../managed-navigation.ts';
import { useManagedPaging } from '../managed-paging.ts';
import { sessionPageRead, useManagedSession, useManagedThreads } from '../managed-reads.ts';
import { useReaderPosition } from '../navigation.tsx';
import { useAgentAttention, useManagedEvents } from '../reads.ts';
import { pageRead, ResourceView } from '../resource.tsx';
import type { ConsoleNavigation } from '../types.ts';
import { useArchiveAction } from './archive-managed-resource.tsx';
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

function conversationLocation({ data, agentId, sessionId, location }: SessionScreenProps) {
  return {
    workspace: data.workspace.id,
    agent: agentId,
    session: sessionId,
    ...(location.thread === undefined ? {} : { thread: location.thread }),
  };
}

export function ManagedSessionScreen(props: SessionScreenProps): ReactNode {
  const { data, agentId, sessionId } = props;
  const router = useRouter();
  const request = useMemo(() => data.reads.session(agentId, sessionId), [data, agentId, sessionId]);
  const read = useManagedSession(data, request);
  const sessionRead = pageRead(read, request.id);

  if (props.location.isSessionEvidence === true) {
    return (
      <ManagedSessionEvidence
        data={data}
        sessionRead={sessionRead}
        agentId={agentId}
        sessionId={sessionId}
        location={props.location}
      />
    );
  }

  const sessions = { workspace: data.workspace.id, agent: agentId };
  const back = {
    label: read.kind === 'ready' ? `Back to ${read.value.agentName} sessions` : 'Back to sessions',
    href: router.buildLocation(managedDestination(sessions)).publicHref,
    onBack: () => props.navigate(sessions),
  };

  if (read.kind !== 'ready') {
    return (
      <WorkbenchPage
        title="Session"
        back={back}
        read={sessionRead}
        retryLabel="Try again"
        body={{ kind: 'single', surface: pendingConversationSurface() }}
      />
    );
  }

  return <SessionReader {...props} session={read.value} sessionRead={sessionRead} back={back} />;
}

function SessionReader(
  props: SessionScreenProps & {
    readonly session: ManagedSession;
    readonly sessionRead: PageRead<ManagedSession>;
    readonly back: WorkbenchBack;
  },
): ReactNode {
  const { data, agentId, sessionId, session, location, navigate } = props;
  const router = useRouter();
  const workspace = data.workspace.id;
  const conversation = conversationLocation(props);
  const wakeRequest = location.wakeRequest;
  const wakeReviewPair = location.wakeReviewPair;
  const isOwner = data.workspace.role === MembershipRole.Owner;
  const canReviewWake = wakeRequest !== undefined && isOwner;
  const attention = useAgentAttention(data, agentId);
  const activeSessionId = attention?.sessionId;
  const queueIndex = attention?.queuedSessionIds.indexOf(sessionId) ?? -1;
  const isHistoric = location.through !== undefined;
  const isArchived = typeof session.archivedAt === 'string';
  const isCurrentSession = location.thread === undefined && !isHistoric;
  const canArchive = isCurrentSession && session.archivedAt === null && session.status === 'idle';
  const stop = useSessionStop(data, agentId, session);
  const archive = useArchiveAction('session', session.title ?? sessionId, () =>
    data.managed.archiveSession({ agentId, sessionId }),
  );
  const destination = managedDestination({ workspace, agent: agentId, session: sessionId, isSessionEvidence: true });
  const access = isCurrentSession && isOwner && (
    <ExoWakeCredentials
      key={sessionId}
      data={data}
      sessionId={sessionId}
      isLive={!isArchived && session.status !== 'terminated'}
    />
  );
  const actions: PageActions = [
    {
      kind: 'navigation',
      label: 'Evidence',
      href: router.buildLocation(destination).publicHref,
      onNavigate: () => {
        void router.navigate({ ...destination, state: { sessionReaderOrigin: { selection: location, steps: 1 } } });
      },
    },
    ...(isHistoric
      ? ([
          {
            kind: 'navigation',
            label: 'Latest events',
            href: router.buildLocation(managedDestination(conversation)).publicHref,
            onNavigate: () => navigate(conversation),
          },
        ] as const)
      : canArchive
        ? ([archive] as const)
        : ([] as const)),
  ];
  const status = isArchived
    ? ({ label: 'Archived', tone: 'neutral' } as const)
    : sessionStatus({
        status: session.status,
        stopReason: stop?.stopReason,
        isExecuting: activeSessionId === sessionId,
        queuePosition: queueIndex + 1,
      });

  const review = (wakeRequest !== undefined || wakeReviewPair !== undefined) && (
    <>
      {canReviewWake && (
        <ExoWakeApproval
          key={wakeRequest}
          data={data}
          session={session}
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
          session={session}
          pairId={wakeReviewPair}
          close={() => navigate({ workspace, agent: agentId, session: sessionId })}
        />
      )}
      {wakeReviewPair !== undefined && !isOwner && (
        <ReadingColumn>
          <FormStatus status="error" message="A workspace owner must pair a review client for this session." />
        </ReadingColumn>
      )}
    </>
  );
  const activity = useSessionActivity({
    ...props,
    conversation,
    stop,
    review,
    access: (
      <>
        {typeof activeSessionId === 'string' && activeSessionId !== sessionId && (
          <TextButton
            title={attention?.sessionTitle ?? undefined}
            onClick={() => navigate({ workspace, agent: agentId, session: activeSessionId })}
          >
            Agent working in another session
          </TextButton>
        )}
        {access}
      </>
    ),
  });

  const read = sessionPageRead(props.sessionRead, activity.read);

  return (
    <WorkbenchPage
      read={read}
      retryLabel={read.data === undefined ? 'Try again' : 'Retry refresh'}
      title={session.title ?? session.agentName}
      back={props.back}
      status={status}
      actions={actions}
      body={{
        kind: 'single',
        surface:
          read.data === undefined ? pendingConversationSurface() : workbenchSurface({ surface: activity.surface }),
      }}
    />
  );
}

function useSessionStop(data: ConsoleData, agentId: string, session: ManagedSession) {
  const latest = useMemo(() => data.reads.sessionStatus(agentId, session.id), [data, agentId, session.id]);
  const authority = useManagedEvents(data, latest);

  const status =
    authority.kind === 'ready' && authority.refresh.kind !== 'failed' ? authority.value.items[0] : undefined;

  return session.status === 'idle' && status?.type === 'session.status_idle' ? status : undefined;
}

function useSessionActivity({
  data,
  conversation,
  agentId,
  sessionId,
  session,
  location,
  navigate,
  access,
  review,
  stop,
}: SessionScreenProps & {
  readonly conversation: ReturnType<typeof conversationLocation>;
  readonly session: ManagedSession;
  readonly access: ReactNode;
  readonly review: ReactNode;
  readonly stop: ReturnType<typeof useSessionStop>;
}) {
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

  const header = (
    <Stack isCompact>
      {access}
      <ResourceView state={threads} label="Loading session threads" placeholder={<FieldPlaceholder width="16ch" />}>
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
    </Stack>
  );
  const composer = canCompose && (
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
  );
  const read = pageRead(events, request.id);

  return {
    read,
    surface: viewportSurface<NonNullable<typeof read.data>>({
      label: 'Session activity',
      aspectRatio: 'fill',
      render: (page) => (
        <SessionTranscript
          header={header}
          composer={composer}
          review={review}
          events={page.items.toReversed()}
          agentName={session.agentName}
          reader={reader}
          threadId={location.thread}
          onOpenThread={selectThread}
          eventHref={(eventId, through) =>
            new URL(
              router.buildLocation(managedDestination({ ...conversation, eventId, through })).publicHref,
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
      ),
    }),
  };
}
