import { Button, Muted, Stack } from '@mechane-ai/elements';
import { FieldPlaceholder, Skeleton, toast } from '@mechane-ai/elements/feedback';
import { Field, SelectControl } from '@mechane-ai/elements/forms';
import { Workbench, WorkbenchScroll } from '@mechane-ai/elements/layout';
import { UnsafePageInset, UnsafePageSection } from '@mechane-ai/elements/unsafe';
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

  const command = useManagedCommand({
    onError: (message) => toast.error({ title: 'Routine action failed', description: message }),
  });

  const occurrenceIds = useRef(new Map<RoutineId, RoutineOccurrenceId>());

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

  return (
    <Workbench>
      <WorkbenchScroll label="Routines">
        {routineId === undefined ? (
          <UnsafePageSection
            reason="Sub-view section inside AgentScreen ListPage workbench with sticky header and create action"
            title="Routines"
            actions={
              <Button variant="solid" onClick={create}>
                New routine
              </Button>
            }
          >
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
          </UnsafePageSection>
        ) : (
          <UnsafePageSection
            reason="Sub-view section inside AgentScreen ListPage workbench for routine creation"
            title="New routine"
          >
            <UnsafePageInset reason="Insets routine creation form inside UnsafePageSection">
              <CreateAgentRoutine
                data={data}
                agentId={agentId}
                routineId={routineId}
                onCancel={() => setRoutineId(undefined)}
                onCreated={() => {
                  setPages([]);
                  setRoutineId(undefined);
                  toast.success({ title: 'Routine created' });
                }}
              />
            </UnsafePageInset>
          </UnsafePageSection>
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
        <ResourceView
          state={sessions}
          label="Loading target sessions"
          placeholder={<FieldPlaceholder label="Target session" />}
        >
          {(page, notice) => {
            const next = page.next;
            const goNext = next === null || isPending ? undefined : () => setPages([...pages, next]);

            return (
              <Stack isCompact>
                {notice}
                {options.length === 0 ? (
                  <Muted>No active sessions on this page.</Muted>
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
