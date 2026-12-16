import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import { ActiveNativeSessions, enqueue, sessionState, Slot } from './scheduler.ts';

const ACTIVE_WAKE_MS = 1000;

export async function managedWakeDeadline(
  harness: Harness,
  pending: ReadonlyArray<number | null>,
): Promise<number | null> {
  const native = harness.wake();
  const now = Date.now();

  const active = await harness.commit(async (transaction) => {
    const slot = await transaction.doc(Slot);

    if (slot.owner !== null || slot.head !== null) {
      return [now + ACTIVE_WAKE_MS];
    }

    const wakes: Array<number> = [];

    for (const id of await ActiveNativeSessions.allInTransaction(transaction)) {
      const state = await sessionState(transaction, id);
      const checkAt = state.nextDispatchCheckAt;

      if (typeof checkAt === 'number' && state.status === 'running') {
        if (checkAt <= now) {
          await enqueue(transaction, id);
        }

        wakes.push(checkAt);

        continue;
      }

      const isAdvancing = state.submission !== null && state.waiting === null && !state.isBudgetReached;

      if (native.active && (state.retiringConversation !== null || isAdvancing)) {
        wakes.push(now + ACTIVE_WAKE_MS);
      }
    }

    return wakes;
  }, BACKGROUND_CONTEXT);

  const deadlines = [...active, native.at, ...pending].filter((time) => typeof time === 'number');

  if (deadlines.length === 0) {
    return null;
  }

  return Math.min(...deadlines);
}
