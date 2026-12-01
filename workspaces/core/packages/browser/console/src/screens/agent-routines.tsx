import { Button, Stack } from '@mechane-ai/elements';
import { Notice, Skeleton } from '@mechane-ai/elements/feedback';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import { PageInset, PageSection, Workbench, WorkbenchScroll } from '@mechane-ai/elements/layout';
import type { ConsoleData } from '@mechane/console-data';
import { RoutineForm, RoutineList, SessionPagination } from '@mechane/console-views';
import type { Routine } from '@mechane/protocol';
import { ManagedSessionId, RoutineId, RoutineOccurrenceId } from '@mechane/records';
import { useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useManagedCommand } from '../managed-command.ts';
import { useManagedSessions } from '../managed-reads.ts';
import { ResourceView } from '../resource.tsx';
import { useRoutines } from '../routine-reads.ts';

type AgentRoutinesProps = {
  readonly data: ConsoleData;
  readonly agentId: string;
  readonly sessionHref: (sessionId: string) => string;
};

export function AgentRoutines({ data, agentId, sessionHref }: AgentRoutinesProps): ReactNode {
  const [routineId, setRoutineId] = useState<RoutineId>();
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const list = useMemo(() => data.reads.routines(agentId, cursor), [data, agentId, cursor]);
  const routines = useRoutines(data, list);
  const command = useManagedCommand();
  const [result, setResult] = useState<string>();
  const occurrenceIds = useRef(new Map<RoutineId, RoutineOccurrenceId>());

  function create(): void {
    setRoutineId(RoutineId.make(crypto.randomUUID()));
  }

  function run(routine: Routine): void {
    const target = RoutineId.make(routine.routineId);
    const occurrenceId = occurrenceIds.current.get(target) ?? RoutineOccurrenceId.make(crypto.randomUUID());

    occurrenceIds.current.set(target, occurrenceId);
    setResult(undefined);
    command.run(
      `${routine.routineId}:run`,
      () => data.routines.run({ routineId: target, occurrenceId }),
      () => {
        occurrenceIds.current.delete(target);
        setResult(`Run requested for ${routine.name}.`);
      },
    );
  }

  function changeSchedule(routine: Routine): void {
    const target = RoutineId.make(routine.routineId);
    const update = routine.isPaused ? data.routines.resume : data.routines.pause;

    setResult(undefined);
    command.run(
      `${routine.routineId}:schedule`,
      () => update({ routineId: target }),
      () => {
        setResult(routine.isPaused ? `Resumed ${routine.name}.` : `Paused ${routine.name}.`);
      },
    );
  }

  return (
    <Workbench>
      <WorkbenchScroll label="Routines">
        {routineId === undefined ? (
          <PageSection
            title="Routines"
            actions={
              <Button variant="solid" onClick={create}>
                New routine
              </Button>
            }
          >
            {command.error !== undefined && <Notice hasError>{command.error}</Notice>}
            {result !== undefined && <Notice>{result}</Notice>}
            <ResourceView state={routines} label="Loading routines" placeholder={<Skeleton width={176} />}>
              {(page, notice) => {
                const next = page.next;
                const goNext = next === null ? undefined : () => setPages([...pages, next]);

                return (
                  <>
                    {notice}
                    <RoutineList
                      routines={page.items}
                      pending={command.pending}
                      sessionHref={sessionHref}
                      onRun={run}
                      onPause={changeSchedule}
                    />
                    <SessionPagination
                      onPrevious={pages.length > 0 ? () => setPages(pages.slice(0, -1)) : undefined}
                      onNext={goNext}
                    />
                  </>
                );
              }}
            </ResourceView>
          </PageSection>
        ) : (
          <PageSection title="New routine">
            <PageInset>
              <CreateAgentRoutine
                data={data}
                agentId={agentId}
                routineId={routineId}
                onCancel={() => setRoutineId(undefined)}
                onCreated={() => {
                  setPages([]);
                  setRoutineId(undefined);
                }}
              />
            </PageInset>
          </PageSection>
        )}
      </WorkbenchScroll>
    </Workbench>
  );
}

type CreateRoutineProps = Pick<AgentRoutinesProps, 'data' | 'agentId'> & {
  readonly routineId: RoutineId;
  readonly onCreated: () => void;
  readonly onCancel: () => void;
};

function CreateAgentRoutine({ data, agentId, routineId, onCreated, onCancel }: CreateRoutineProps): ReactNode {
  const [sessionId, selectSession] = useState<string | null>(null);
  const [pages, setPages] = useState<ReadonlyArray<string>>([]);
  const cursor = pages.at(-1) ?? null;
  const request = useMemo(() => data.reads.sessions(agentId, cursor), [data, agentId, cursor]);
  const sessions = useManagedSessions(data, request);
  const command = useManagedCommand();
  const isPending = command.pending !== undefined;

  const available =
    sessions.kind === 'ready'
      ? sessions.value.items.filter(
          (session) => typeof session.archivedAt !== 'string' && session.status !== 'terminated',
        )
      : [];

  const selection = available.find((session) => session.id === sessionId);
  const previous = pages.length > 0 && !isPending ? () => setPages(pages.slice(0, -1)) : undefined;
  const selectedId = selection?.id ?? null;

  const options = available.map((session) => {
    const title = session.title ?? '';

    return { value: session.id, label: title.length === 0 ? session.id : title };
  });

  return (
    <RoutineForm
      sessionId={selectedId}
      error={command.error}
      isPending={isPending}
      onCancel={onCancel}
      onCreate={(draft) => {
        const target = ManagedSessionId.make(draft.sessionId);

        command.run('create', () => data.routines.create({ ...draft, routineId, sessionId: target }), onCreated);
      }}
      sessionPicker={
        <ResourceView state={sessions} label="Loading target sessions" placeholder={<Skeleton width={176} />}>
          {(page, notice) => {
            const next = page.next;
            const goNext = next === null || isPending ? undefined : () => setPages([...pages, next]);

            return (
              <Stack isCompact>
                {notice}
                {options.length === 0 ? (
                  <Notice>No active sessions on this page.</Notice>
                ) : (
                  <Field.Root name="sessionId" disabled={isPending}>
                    <Field.Label>Target session</Field.Label>
                    <SelectControl
                      label="Target session"
                      value={selectedId}
                      items={options}
                      onValueChange={selectSession}
                      disabled={isPending}
                      required
                    />
                  </Field.Root>
                )}
                <SessionPagination onPrevious={previous} onNext={goNext} />
              </Stack>
            );
          }}
        </ResourceView>
      }
    />
  );
}
