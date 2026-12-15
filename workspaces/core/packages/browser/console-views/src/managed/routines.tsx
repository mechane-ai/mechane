import { Button, Row, Stack } from '@mechane-ai/elements';
import { collectionSurface, detailItems, Details, tableColumns } from '@mechane-ai/elements/collections';
import type { CollectionSurfaceSpec } from '@mechane-ai/elements/collections';
import type { ReadState } from '@mechane-ai/elements/feedback';
import { Dialog } from '@mechane-ai/elements/overlays';
import type { Routine } from '@mechane/protocol';
import { DateTime, Option } from 'effect';
import type { ReactNode } from 'react';
import { consoleTimestampOptions } from '../record-time.ts';
import { MANAGED_NAME_WIDTH_PX } from './lists.tsx';
import { managedTime } from './timestamp.tsx';

type RoutineListProps = Pick<CollectionSurfaceSpec<Routine>, 'pagination'> & {
  readonly read: ReadState<ReadonlyArray<Routine>>;
  readonly sessionHref: (sessionId: string) => string;
  readonly onOpenSession: (sessionId: string) => void;
  readonly onSelect: (routineId: string) => void;
};

function wakeTime(time: Option.Option<DateTime.Utc>): number | undefined {
  return Option.isSome(time) ? DateTime.toEpochMillis(time.value) : undefined;
}

export function routineListSurface({ read, sessionHref, onOpenSession, onSelect, ...paging }: RoutineListProps) {
  return collectionSurface<Routine>({
    read,
    ...paging,
    caption: 'Routines',
    emptyTitle: 'No routines',
    emptyMessage: 'Create a routine to send work to an existing session.',
    getRowId: (routine) => routine.routineId,
    rowAction: {
      kind: 'local',
      label: (routine) => `Manage ${routine.name}`,
      onAction: (routine) => onSelect(routine.routineId),
    },
    columns: [
      tableColumns.primary({
        id: 'name',
        label: 'Routine',
        width: MANAGED_NAME_WIDTH_PX,
        text: (routine) => routine.name,
        secondary: (routine) => `Every ${routine.intervalMinutes} min`,
      }),
      tableColumns.status({
        id: 'status',
        label: 'Status',
        value: (routine) => (routine.isPaused ? 'Paused' : 'Active'),
        tone: (routine) => (routine.isPaused ? 'neutral' : 'positive'),
      }),
      tableColumns.link({
        id: 'target',
        label: 'Target session',
        isSecondary: true,
        text: () => 'Open session',
        href: (routine) => sessionHref(routine.sessionId),
        onNavigate: (routine) => onOpenSession(routine.sessionId),
      }),
      tableColumns.timestamp({
        id: 'next',
        label: 'Next wake (UTC)',
        isSecondary: true,
        ms: (routine) => wakeTime(routine.nextDueAt),
        fallback: 'Not scheduled',
        ...consoleTimestampOptions,
      }),
      tableColumns.timestamp({
        id: 'last',
        label: 'Last wake (UTC)',
        isSecondary: true,
        ms: (routine) => wakeTime(routine.lastDeliveredAt),
        fallback: 'None recorded',
        ...consoleTimestampOptions,
      }),
    ],
  });
}

type RoutineActionsProps = {
  readonly routine: Routine;
  readonly sessionHref: string;
  readonly onOpenSession: () => void;
  readonly pending: string | undefined;
  readonly onRun: (routine: Routine) => void;
  readonly onPause: (routine: Routine) => void;
  readonly onClose: () => void;
};

export function RoutineActions({
  routine,
  sessionHref,
  onOpenSession,
  pending,
  onRun,
  onPause,
  onClose,
}: RoutineActionsProps): ReactNode {
  const isPending = pending !== undefined;
  const scheduleAction = routine.isPaused ? 'Resume' : 'Pause';

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !isPending) {
          onClose();
        }
      }}
    >
      <Dialog.Backdrop />
      <Dialog.Popup>
        <Dialog.Title>{routine.name}</Dialog.Title>
        <Dialog.Description>
          {routine.isPaused ? 'Paused' : 'Active'} · Every {routine.intervalMinutes} min
        </Dialog.Description>
        <Stack>
          <Details
            items={[
              detailItems.link('Target session', 'Open session', sessionHref, onOpenSession),
              detailItems.timestamp('Next wake', wakeTime(routine.nextDueAt), {
                ...managedTime,
                fallback: 'Not scheduled',
              }),
              detailItems.timestamp('Last wake delivered', wakeTime(routine.lastDeliveredAt), {
                ...managedTime,
                fallback: 'None recorded',
              }),
            ]}
          />
          <Row>
            <Button
              aria-label={`Run ${routine.name} now`}
              disabled={isPending}
              isPending={pending === `${routine.routineId}:run`}
              pendingLabel="Requesting run…"
              onClick={() => onRun(routine)}
            >
              Run now
            </Button>
            <Button
              aria-label={`${scheduleAction} ${routine.name}`}
              disabled={isPending}
              isPending={pending === `${routine.routineId}:schedule`}
              pendingLabel={routine.isPaused ? 'Resuming…' : 'Pausing…'}
              onClick={() => onPause(routine)}
            >
              {scheduleAction}
            </Button>
            <Dialog.Close render={<Button disabled={isPending} />}>Close</Dialog.Close>
          </Row>
        </Stack>
      </Dialog.Popup>
    </Dialog.Root>
  );
}
