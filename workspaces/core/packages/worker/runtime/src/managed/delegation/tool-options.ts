import type { Context } from '@earendil-works/chord/context';
import type { Harness, Tx } from '@earendil-works/pi-durable';
import type { ExclusiveEffect } from '../execution-gate.ts';
import type { DispatchControl } from '../native-dispatch.ts';
import { waitForNativeDispatch } from '../native-dispatch.ts';
import type { ManagedAgentScope } from '../protocol.ts';
import { ToolCalls } from './records.ts';

export type CoordinatorToolOptions = Pick<DispatchControl, 'withDispatchAdmission'> & {
  readonly exclusive: ExclusiveEffect;
  readonly scope: ManagedAgentScope;
  readonly sessionId: string;
  readonly roster: string;
  readonly harness: () => Harness;
  readonly wake: () => void;
};

export async function runCoordinatorTool<T>(
  options: CoordinatorToolOptions,
  context: Context,
  nativeId: string,
  operation: (transaction: Tx) => Promise<T>,
): Promise<T> {
  const harness = options.harness();
  const call = { sessionId: options.sessionId, kind: 'none' as const };
  const key = JSON.stringify([call.sessionId, nativeId]);

  return await waitForNativeDispatch({ ...options, call, harness, context }, async (signal) => {
    const existing = await harness.snapshot(ToolCalls, key, context);

    async function commit() {
      return await harness.commit((transaction) => {
        signal.throwIfAborted();

        return operation(transaction);
      }, context);
    }

    if (existing !== undefined && existing.threadId !== '') {
      return await commit();
    }

    return await options.withDispatchAdmission(commit);
  });
}
