import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { recoverDelegateWorkerLeases } from './delegation/worker-loss.ts';
import type { ManagedAgentEngine } from './engine.ts';
import { recoverLocalWorkerLease } from './local-worker-loss.ts';
import type { ManagedWorkerLease } from './protocol.ts';

export async function recoverManagedWorkerLease(engine: ManagedAgentEngine, input: ManagedWorkerLease): Promise<void> {
  const { changed } = await engine.harness.commit(
    (transaction) => recoverLocalWorkerLease(transaction, input),
    BACKGROUND_CONTEXT,
  );

  if (changed) {
    engine.options.wake();
  }

  await recoverDelegateWorkerLeases(engine, input);
}
