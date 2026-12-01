import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { appendManagedEvent, managedStableEventId } from './event-log/write.ts';
import type { AdmissionSession } from './input-turns.ts';
import type { ManagedEvent } from './protocol.ts';
import { readManagedSessionState } from './thread-state.ts';

type RoutineScope = {
  readonly sessionId: string;
  readonly threadId?: string | undefined;
  readonly workerLeaseId?: string | undefined;
  readonly routine?: { readonly routineId: string; readonly occurrenceId: string } | undefined;
};

type Prepared = { readonly events?: ReadonlyArray<ManagedEvent>; readonly stableKey?: string };

export async function prepareRoutineAdmission(
  transaction: Tx,
  {
    scope,
    inputs,
    state,
  }: {
    readonly scope: RoutineScope;
    readonly inputs: ReadonlyArray<ManagedInputEvent>;
    readonly state: AdmissionSession;
  },
): Promise<Prepared> {
  const { sessionId, threadId, workerLeaseId, routine } = scope;

  if (routine === undefined) {
    return {};
  }

  const event = inputs[0];

  const hasPrimaryScope = threadId === undefined && workerLeaseId === undefined;

  if (!hasPrimaryScope || inputs.length !== 1 || event?.type !== 'user.message') {
    return failManagedRequest(HttpStatusCode.BadRequest, 'A routine requires one primary-session message');
  }

  const stableKey = JSON.stringify(['routine', routine.routineId, routine.occurrenceId]);
  const eventId = await managedStableEventId(sessionId, null, stableKey);
  const existing = await sessionEvents(sessionId).describe(transaction, eventId);

  if (existing !== undefined) {
    return { events: [await appendManagedEvent(transaction, { sessionId, stableKey }, event)] };
  }

  const activity = await readManagedSessionState(transaction, sessionId);

  if (
    activity.status === 'running' ||
    activity.stop_reason?.['type'] === 'requires_action' ||
    state.pendingHead !== state.pendingTail
  ) {
    return { events: [] };
  }

  return { stableKey };
}
