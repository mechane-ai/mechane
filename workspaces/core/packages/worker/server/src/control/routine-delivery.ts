import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { ManagedRequest } from '../managed/types.ts';
import { finishRecoveryBatches } from './finish-recovery.ts';

type Services = Pick<ManagedRequest, 'store' | 'configuration' | 'sessions' | 'wakeInstalledSession'>;

type DeliveryKey = {
  readonly workspaceId: string;
  readonly routineId: string;
  readonly occurrenceId?: string | undefined;
};

const DELIVERY_CONCURRENCY = 4;

export async function deliverRoutine(services: Services, target: DeliveryKey): Promise<void> {
  const { routineId } = target;
  const schedule = services.store.managed.routines.schedule;
  const ticket = await schedule.claim(target);

  if (ticket === undefined) {
    return;
  }

  try {
    const { scope, sessionId, occurrenceId, dispatchId, instructions } = ticket;
    const runtime = await getSessionRuntime({ ...services, scope }, sessionId);
    const text = `Routine ${routineId}\nOccurrence ${occurrenceId}\n\n${instructions.replaceAll('{{occurrence_id}}', occurrenceId)}`;

    const events = await runtime.send({
      sessionId,
      routine: { routineId, occurrenceId, dispatchId },
      events: [{ type: 'user.message', content: [{ type: 'text', text }] }],
    });

    await schedule.settle(ticket, events.length === 1);
  } catch (cause) {
    await schedule.settle(ticket, false);

    throw cause;
  }
}

export async function deliverRoutines(services: Services, maxRows: number): Promise<void> {
  const schedule = services.store.managed.routines.schedule;

  await schedule.reserve(maxRows);

  await finishRecoveryBatches({
    targets: await schedule.pending(maxRows),
    concurrency: DELIVERY_CONCURRENCY,
    step: (key) => `routine-${key.routineId}`,
    work: (key) => deliverRoutine(services, key),
    failureMessage: 'Some routine deliveries need a retry',
  });
}
