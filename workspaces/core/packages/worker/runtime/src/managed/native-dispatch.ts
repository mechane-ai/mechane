import type { Context } from '@earendil-works/chord/context';
import type { Harness } from '@earendil-works/pi-durable';
import type { ExclusiveEffect } from './execution-gate.ts';
import { waitForOwner } from './ownership.ts';
import type { ManagedToolCall } from './pi-tools.ts';
import { release, sessionState, Slot } from './scheduler.ts';
import type { ManagedToolEvaluator } from './tools/auto-policy.ts';

const DISPATCH_RECHECK_MS = 30_000;

export type NativeDispatch = {
  readonly harness: Harness;
  readonly call: ManagedToolCall;
  readonly context: Context;
  readonly wake: () => void;
  readonly exclusive: ExclusiveEffect;
  readonly evaluate: ManagedToolEvaluator;
  readonly isDispatchHeld: () => Promise<boolean>;
  readonly withDispatchAdmission: <T>(commit: () => Promise<T>) => Promise<T | null>;
};

export async function waitForNativeDispatch<T>(
  { harness, call, context, exclusive, wake }: NativeDispatch,
  dispatchIfReady: (signal: AbortSignal) => Promise<T | null>,
): Promise<T> {
  async function dispatch() {
    await waitForOwner(harness, call.sessionId, context);

    return await exclusive(context.abortSignal, async (signal) => {
      const result = await dispatchIfReady(signal);

      if (result !== null) {
        return result;
      }

      await harness.commit(async (transaction) => {
        const state = await sessionState(transaction, call.sessionId);
        const slot = await transaction.doc(Slot);

        if (state.interrupt !== null || state.isArchived || slot.owner !== state.id) {
          throw new Error('The tool execution has ended');
        }

        state.nextDispatchCheckAt = Date.now() + DISPATCH_RECHECK_MS;

        await release(transaction, state.id);
      }, context);
      wake();

      return null;
    });
  }

  let result = await dispatch();

  while (result === null) {
    result = await dispatch();
  }

  return result;
}
