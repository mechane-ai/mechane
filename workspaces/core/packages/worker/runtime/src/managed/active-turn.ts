import type { Tx } from '@earendil-works/pi-durable';
import { failManagedRequest } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { Slot } from './scheduler.ts';
import type { sessionState } from './scheduler.ts';

type TurnState = Awaited<ReturnType<typeof sessionState>>;

type RequireActiveTurnInput = { readonly transaction: Tx; readonly state: TurnState };

export async function requireActiveTurn({ transaction, state }: RequireActiveTurnInput): Promise<void> {
  const slot = await transaction.doc(Slot);

  const ownsTurn = slot.owner === state.id && state.activeEvent !== null;
  const isPaused = state.waiting !== null || state.isBudgetReached;
  const isClosing = state.isArchived || state.mutationId !== null || state.interrupt !== null;

  if (!ownsTurn || isPaused || isClosing) {
    failManagedRequest(HttpStatusCode.Conflict, 'The session turn has ended');
  }
}
