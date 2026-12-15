import { Muted, Stack } from '@mechane-ai/elements';
import { FieldPlaceholder, mapReadState, toast } from '@mechane-ai/elements/feedback';
import { FormField } from '@mechane-ai/elements/forms';
import type { ConsoleData } from '@mechane/console-data';
import { RoutineActions, routineFormSurface, routineListSurface, SessionPagination } from '@mechane/console-views';
import type { Routine } from '@mechane/protocol';
import { ManagedSessionId, RoutineId, RoutineOccurrenceId } from '@mechane/records';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { submitManaged, useManagedCommand } from '../managed-command.ts';
import { collectionPagination } from '../managed-paging.ts';
import { useManagedSessions } from '../managed-reads.ts';
import { pageRead, ResourceView } from '../resource.tsx';
import { useRoutines } from '../routine-reads.ts';
import type { AgentRoute } from './agent-page.tsx';
import { AgentPage } from './agent-page.tsx';

type AgentRoutinesProps = AgentRoute & {
  readonly data: ConsoleData;
  readonly sessionHref: (sessionId: string) => string;
};

export function AgentRoutines({ data, agentRead, agentId, navigate, sessionHref }: AgentRoutinesProps): ReactNode {
  const [routineId, setRoutineId] = useState<RoutineId>();
  const [selectedId, setSelectedId] = useState<string>();
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const list = useMemo(() => data.reads.routines(agentId, cursor), [data, agentId, cursor]);
  const routines = useRoutines(data, list);

  const command = useManagedCommand({
    onError: (message) => toast.error({ title: 'Routine action failed', description: message }),
  });

  const occurrenceIds = useRef(new Map<RoutineId, RoutineOccurrenceId>());

  function openSession(session: string): void {
    navigate({ workspace: data.workspace.id, agent: agentId, session });
  }

  function create(): void {
    setRoutineId(RoutineId.make(crypto.randomUUID()));
  }

  function run(routine: Routine): void {
    const target = RoutineId.make(routine.routineId);
    const occurrenceId = occurrenceIds.current.get(target) ?? RoutineOccurrenceId.make(crypto.randomUUID());

    occurrenceIds.current.set(target, occurrenceId);
    command.run(
      `${routine.routineId}:run`,
      () => data.routines.run({ routineId: target, occurrenceId }),
      () => {
        occurrenceIds.current.delete(target);
        toast.success({ title: `Run requested for ${routine.name}` });
      },
    );
  }

  function changeSchedule(routine: Routine): void {
    const target = RoutineId.make(routine.routineId);
    const update = routine.isPaused ? data.routines.resume : data.routines.pause;

    command.run(
      `${routine.routineId}:schedule`,
      () => update({ routineId: target }),
      () => {
        toast.success({ title: routine.isPaused ? `Resumed ${routine.name}` : `Paused ${routine.name}` });
      },
    );
  }

  if (routineId !== undefined && agentRead.data !== undefined) {
    return (
      <CreateAgentRoutine
        data={data}
        agentRead={agentRead}
        agentId={agentId}
        navigate={navigate}
        routineId={routineId}
        onCancel={() => setRoutineId(undefined)}
        onCreated={() => {
          setPages([]);
          setRoutineId(undefined);
          toast.success({ title: 'Routine created' });
        }}
      />
    );
  }

  const read = pageRead(routines, list.id);
  const selected = agentRead.data && read.data?.items.find((routine) => routine.routineId === selectedId);
  const next = read.data?.next ?? null;
  const previousPage = pages.length === 0 ? undefined : () => setPages(pages.slice(0, -1));
  const nextPage = next === null ? undefined : () => setPages([...pages, next]);

  return (
    <>
      <AgentPage
        data={data}
        agentRead={agentRead}
        agentId={agentId}
        navigate={navigate}
        section="routines"
        initialContent={read}
        body={{
          kind: 'single',
          tools: [{ kind: 'local', label: 'New routine', emphasis: 'primary', onAction: create }],
          surface: routineListSurface({
            read: mapReadState(read, (page: NonNullable<typeof read.data>) => page.items),
            sessionHref,
            onOpenSession: openSession,
            onSelect: setSelectedId,
            ...collectionPagination(previousPage, nextPage),
          }),
        }}
      />
      {selected !== undefined && (
        <RoutineActions
          routine={selected}
          sessionHref={sessionHref(selected.sessionId)}
          onOpenSession={() => openSession(selected.sessionId)}
          pending={command.pending}
          onRun={run}
          onPause={changeSchedule}
          onClose={() => setSelectedId(undefined)}
        />
      )}
    </>
  );
}

type CreateRoutineProps = Omit<AgentRoutinesProps, 'sessionHref'> & {
  readonly routineId: RoutineId;
  readonly onCreated: () => void;
  readonly onCancel: () => void;
};

function CreateAgentRoutine({
  data,
  agentRead,
  agentId,
  navigate,
  routineId,
  onCreated,
  onCancel,
}: CreateRoutineProps): ReactNode {
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.sessions(agentId, cursor), [data, agentId, cursor]);
  const sessions = useManagedSessions(data, request);

  const available =
    sessions.kind === 'ready'
      ? sessions.value.items.filter(
          (session) => typeof session.archivedAt !== 'string' && session.status !== 'terminated',
        )
      : [];

  const options = available.map((session) => {
    const title = session.title ?? '';

    return { value: session.id, label: title.length === 0 ? session.id : title };
  });

  function sessionPicker(isSubmitting: boolean): ReactNode {
    return (
      <ResourceView
        state={sessions}
        label="Loading target sessions"
        placeholder={<FieldPlaceholder label="Target session" />}
      >
        {(page, notice) => {
          const next = page.next;

          return (
            <Stack isCompact>
              {notice}
              {options.length === 0 ? (
                <Muted>No active sessions on this page.</Muted>
              ) : (
                <FormField.Select name="sessionId" label="Target session" items={options} required />
              )}
              <SessionPagination
                onPrevious={pages.length > 0 && !isSubmitting ? () => setPages(pages.slice(0, -1)) : undefined}
                onNext={next === null || isSubmitting ? undefined : () => setPages([...pages, next])}
              />
            </Stack>
          );
        }}
      </ResourceView>
    );
  }

  return (
    <AgentPage
      data={data}
      agentRead={agentRead}
      agentId={agentId}
      navigate={navigate}
      section="routines"
      body={{
        kind: 'single',
        surface: routineFormSurface({
          recordKey: routineId,
          sessionIds: options.map((item) => item.value),
          sessionPicker,
          onCancel,
          onCreate: (draft) =>
            submitManaged(() =>
              data.routines.create({ ...draft, routineId, sessionId: ManagedSessionId.make(draft.sessionId) }),
            ),
          onSuccess: onCreated,
        }),
      }}
    />
  );
}
