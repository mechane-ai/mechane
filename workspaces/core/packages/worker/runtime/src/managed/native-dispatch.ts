import type { Context } from '@earendil-works/chord/context';
import type { Harness, Tx } from '@earendil-works/pi-durable';
import type { WithControl } from '../actor/types.ts';
import { writeActorOperationFailure } from '../output/write-actor-diagnostic.ts';
import type { ExclusiveEffect } from './execution-gate.ts';
import { waitForOwner } from './ownership.ts';
import type { ManagedToolCall } from './pi-tools.ts';
import { ActiveNativeSessions, CallReceipts, release, sessionState, Slot } from './scheduler.ts';
import type { ManagedToolEvaluation, ManagedToolEvaluator } from './tools/auto-policy.ts';

const DISPATCH_RECHECK_MS = 30_000;

type DispatchOwner = {
  readonly harness: Harness;
  readonly context: Context;
  readonly wake: () => void;
  readonly exclusive: ExclusiveEffect;
};

export type NativeDispatch = DispatchOwner &
  DispatchControl & { readonly call: ManagedToolCall; readonly evaluate: ManagedToolEvaluator };

export type DispatchControl = {
  readonly isDispatchHeld: () => Promise<boolean>;
  readonly withDispatchAdmission: <T>(commit: () => Promise<T>) => Promise<T | null>;
};

type DispatchSession = {
  readonly scope: { readonly workspaceId: string };
  readonly publicSessionId: string;
  readonly withControl: WithControl;
};

export function dispatchControl(
  { scope, publicSessionId, withControl }: DispatchSession,
  currentEpoch: () => Promise<number>,
): DispatchControl {
  const target = { workspaceId: scope.workspaceId, sessionId: publicSessionId };

  async function withDispatchAdmission<T>(commit: () => Promise<T>): Promise<T | null> {
    const local = { hasStarted: false };

    try {
      return await withControl((store) =>
        store.managed.installed.dispatch.withAdmission(target, async () => {
          local.hasStarted = true;
          // Admission may have waited on a policy change after the initial lease check.
          await currentEpoch();

          return await commit();
        }),
      );
    } catch (failure) {
      if (local.hasStarted) {
        throw failure;
      }

      writeActorOperationFailure(failure);

      return null;
    }
  }

  return {
    withDispatchAdmission,
    async isDispatchHeld() {
      try {
        return await withControl((store) => store.managed.installed.dispatch.isHeld(target));
      } catch (failure) {
        writeActorOperationFailure(failure);

        return true;
      }
    },
  };
}

type DispatchWait = DispatchOwner & {
  readonly call: { readonly sessionId: string; readonly kind: ManagedToolCall['kind'] | 'none' };
};

export async function deferDispatch(transaction: Tx, call: DispatchWait['call']): Promise<void> {
  const state = await sessionState(transaction, call.sessionId);
  const slot = await transaction.doc(Slot);

  if (state.interrupt !== null || state.isArchived || slot.owner !== state.id) {
    throw new Error('The session execution has ended');
  }

  state.heldKind = call.kind;
  state.nextDispatchCheckAt = Date.now() + DISPATCH_RECHECK_MS;

  if (state.submission === null) {
    await ActiveNativeSessions.put(transaction, state.id, state.id);
  }

  await release(transaction, state.id);
}

export async function waitForNativeDispatch<T>(
  { harness, call, context, exclusive, wake }: DispatchWait,
  dispatchIfReady: (signal: AbortSignal) => Promise<T | null>,
): Promise<T> {
  async function dispatch() {
    await waitForOwner(harness, call.sessionId, context);

    return await exclusive(context.abortSignal, async (signal) => {
      const result = await dispatchIfReady(signal);

      if (result !== null) {
        return result;
      }

      await harness.commit((transaction) => deferDispatch(transaction, call), context);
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

type PublishTool = (transaction: Tx, pointerKey: string, evaluation: ManagedToolEvaluation | null) => Promise<string>;

export async function resolveToolUseId(request: NativeDispatch, commitTool: PublishTool): Promise<string> {
  const { harness, call, context, evaluate, withDispatchAdmission } = request;
  const pointerKey = JSON.stringify([call.sessionId, 'native', call.nativeId]);
  const existing = await harness.snapshot(CallReceipts, pointerKey, context);

  if (existing !== undefined && existing.eventId !== '') {
    return existing.eventId;
  }

  return await waitForNativeDispatch(request, async (signal) => {
    if (call.policy === 'auto' && (await request.isDispatchHeld())) {
      return null;
    }

    const evaluation = await evaluate(call, context);

    if (evaluation === 'held') {
      return null;
    }

    try {
      return await withDispatchAdmission(() =>
        harness.commit((transaction) => {
          signal.throwIfAborted();

          return commitTool(transaction, pointerKey, evaluation);
        }, context),
      );
    } catch (failure) {
      const published = await harness.snapshot(CallReceipts, pointerKey, context);

      if (published === undefined || published.eventId === '') {
        throw failure;
      }

      return published.eventId;
    }
  });
}
