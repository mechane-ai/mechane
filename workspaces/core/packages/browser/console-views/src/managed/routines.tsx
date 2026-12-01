import { Button, Row, Stack, Status, Subheading, TextLink } from '@mechane-ai/elements';
import { Details } from '@mechane-ai/elements/collections';
import { EmptyState } from '@mechane-ai/elements/feedback';
import type { Routine } from '@mechane/protocol';
import { Option } from 'effect';
import type { ReactNode } from 'react';
import { ConsoleTimestamp } from '../record-time.tsx';

type RoutineListProps = {
  readonly routines: ReadonlyArray<Routine>;
  readonly pending: string | undefined;
  readonly sessionHref: (sessionId: string) => string;
  readonly onRun: (routine: Routine) => void;
  readonly onPause: (routine: Routine) => void;
};

export function RoutineList({ routines, pending, sessionHref, onRun, onPause }: RoutineListProps): ReactNode {
  if (routines.length === 0) {
    return <EmptyState title="No routines">Create a routine to send work to an existing session.</EmptyState>;
  }

  return (
    <Stack>
      {routines.map((routine) => (
        <Stack key={routine.routineId} isCompact>
          <Row>
            <Subheading>{routine.name}</Subheading>
            <Status tone={routine.isPaused ? 'neutral' : 'positive'}>{routine.isPaused ? 'Paused' : 'Active'}</Status>
          </Row>
          <Details
            items={[
              {
                label: 'Target session',
                value: <TextLink href={sessionHref(routine.sessionId)}>Open session</TextLink>,
              },
              { label: 'Schedule', value: `Every ${routine.intervalMinutes} min` },
              {
                label: 'Next wake',
                value: Option.isSome(routine.nextDueAt) ? (
                  <ConsoleTimestamp value={routine.nextDueAt.value} />
                ) : (
                  'Not scheduled'
                ),
              },
              {
                label: 'Last wake delivered',
                value: Option.isSome(routine.lastDeliveredAt) ? (
                  <ConsoleTimestamp value={routine.lastDeliveredAt.value} />
                ) : (
                  'None recorded'
                ),
              },
            ]}
          />
          <Row>
            <Button
              aria-label={`Run ${routine.name} now`}
              disabled={pending !== undefined}
              isPending={pending === `${routine.routineId}:run`}
              pendingLabel="Requesting run…"
              onClick={() => onRun(routine)}
            >
              Run now
            </Button>
            <Button
              aria-label={`${routine.isPaused ? 'Resume' : 'Pause'} ${routine.name}`}
              disabled={pending !== undefined}
              isPending={pending === `${routine.routineId}:schedule`}
              pendingLabel={routine.isPaused ? 'Resuming…' : 'Pausing…'}
              onClick={() => onPause(routine)}
            >
              {routine.isPaused ? 'Resume' : 'Pause'}
            </Button>
          </Row>
        </Stack>
      ))}
    </Stack>
  );
}
