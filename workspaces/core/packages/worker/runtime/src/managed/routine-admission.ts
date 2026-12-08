import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { appendManagedEvent, managedStableEventId } from './event-log/write.ts';
import type { AdmissionSession } from './input-turns.ts';
import type { ManagedEvent, ManagedExoWake, ManagedSessionSend } from './protocol.ts';
import { readManagedSessionState } from './thread-state.ts';

export type ScheduledScope = {
  readonly sessionId: string;
  readonly threadId?: string | undefined;
  readonly workerLeaseId?: string | undefined;
  readonly routine?: Pick<NonNullable<ManagedSessionSend['routine']>, 'routineId' | 'occurrenceId'> | undefined;
  readonly exoWake?: ManagedExoWake['exoWake'] | undefined;
};

type Prepared = { readonly events?: ReadonlyArray<ManagedEvent>; readonly stableKey?: string };

export async function prepareScheduledAdmission(
  transaction: Tx,
  {
    scope,
    inputs,
    state,
  }: {
    readonly scope: ScheduledScope;
    readonly inputs: ReadonlyArray<ManagedInputEvent>;
    readonly state: AdmissionSession;
  },
): Promise<Prepared> {
  const { sessionId, threadId, workerLeaseId, routine, exoWake } = scope;

  if (routine === undefined && exoWake === undefined) {
    return {};
  }

  const event = inputs[0];

  const hasPrimaryScope = threadId === undefined && workerLeaseId === undefined;

  if (!hasPrimaryScope || inputs.length !== 1 || event?.type !== 'user.message') {
    return failManagedRequest(HttpStatusCode.BadRequest, 'A scheduled wake requires one primary-session message');
  }

  const stableKey = scheduledKey(scope);
  const eventId = await managedStableEventId(sessionId, null, stableKey);
  const existing = await sessionEvents(sessionId).describe(transaction, eventId);

  if (existing !== undefined) {
    return { events: [await appendManagedEvent(transaction, { sessionId, stableKey }, event)] };
  }

  const activity = await readManagedSessionState(transaction, sessionId);

  const isBusy = activity.status === 'running' || activity.stop_reason?.['type'] === 'requires_action';
  const isExoWakeBlocked = exoWake !== undefined && activity.status !== 'idle';

  if (isBusy || isExoWakeBlocked || state.pendingHead !== state.pendingTail) {
    return { events: [] };
  }

  return { stableKey };
}

function scheduledKey({ routine, exoWake }: ScheduledScope) {
  if (exoWake !== undefined) {
    return JSON.stringify(['exo-work-wake', exoWake.occurrenceId]);
  }

  if (routine !== undefined) {
    return JSON.stringify(['routine', routine.routineId, routine.occurrenceId]);
  }

  throw new Error('Scheduled wake identity is missing');
}
