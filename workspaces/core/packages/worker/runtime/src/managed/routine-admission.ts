import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { exoWakeEventKey } from './event-log/exo-wake.ts';
import type { ManagedInputEvent } from './event-log/inputs.ts';
import { sessionEvents } from './event-log/payload-storage.ts';
import { appendManagedEvent, managedStableEventId } from './event-log/write.ts';
import { admitWakeCommand } from './exo-command.ts';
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
    isBudgetReached,
  }: {
    readonly isBudgetReached: boolean;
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

  const isDirect = exoWake !== undefined && exoWake.commandDigest !== null;
  const isValidInput = isDirect ? inputs.length === 0 : inputs.length === 1 && event?.type === 'user.message';

  if (!hasPrimaryScope || !isValidInput) {
    return failManagedRequest(HttpStatusCode.BadRequest, 'Invalid scheduled input for this session');
  }

  const stableKey = scheduledKey(scope);
  const eventId = await managedStableEventId(sessionId, null, stableKey);
  const existing = await sessionEvents(sessionId).describe(transaction, eventId);

  if (existing !== undefined) {
    // withAdmission already checked the immutable run, grant, occurrence and command digest.
    if (exoWake !== undefined) {
      return { events: [existing.event] };
    }

    if (event === undefined) {
      throw new Error('A routine message is required');
    }

    return { events: [await appendManagedEvent(transaction, { sessionId, stableKey }, event)] };
  }

  const activity = await readManagedSessionState(transaction, sessionId);

  const isBusy = activity.status === 'running' || activity.stop_reason?.['type'] === 'requires_action';
  const isExoWakeBlocked = exoWake !== undefined && activity.status !== 'idle';

  if (isBusy || isExoWakeBlocked || state.pendingHead !== state.pendingTail) {
    return { events: [] };
  }

  if (exoWake !== undefined && exoWake.commandDigest !== null) {
    const { runId, grantId, occurrenceId, commandDigest } = exoWake;
    const command = { runId, grantId, occurrenceId, commandDigest };
    const admitted = await admitWakeCommand(transaction, { state, stableKey, command, isBudgetReached });

    return { events: [admitted] };
  }

  return { stableKey };
}

function scheduledKey({ routine, exoWake }: ScheduledScope) {
  if (exoWake !== undefined) {
    return exoWakeEventKey(exoWake.occurrenceId);
  }

  if (routine !== undefined) {
    return JSON.stringify(['routine', routine.routineId, routine.occurrenceId]);
  }

  throw new Error('Scheduled wake identity is missing');
}
