import type { ManagedIdentitySlot } from '@mechane/agent-slot';
import { serialCalls } from '@mechane/utilities';
import { writeActorOperationFailure } from '../output/write-actor-diagnostic.ts';

export type ExclusiveEffect = <T>(
  signal: AbortSignal | undefined,
  effect: (leaseSignal: AbortSignal) => Promise<T>,
) => Promise<T>;

async function releaseSlot(slot: ManagedIdentitySlot, epoch: number): Promise<void> {
  try {
    await slot.release(epoch);
  } catch (failure) {
    // The effect's own result or failure determines whether it can be repeated.
    writeActorOperationFailure(failure);
  }
}

export function createExecutionGate(slot: ManagedIdentitySlot) {
  const effects = serialCalls();
  const held: { epoch: number | null } = { epoch: null };

  async function currentEpoch(): Promise<number> {
    const expected = held.epoch;

    if (expected === null || (await slot.epoch()) !== expected || held.epoch !== expected) {
      throw new Error('The agent lost its execution slot');
    }

    return expected;
  }

  async function run<T>(
    signal: AbortSignal | undefined,
    effect: (leaseSignal: AbortSignal, epoch: number) => Promise<T>,
  ): Promise<T> {
    return await effects.run({
      run: async () => {
        signal?.throwIfAborted();

        const lease = await slot.acquire(signal);
        held.epoch = lease.epoch;

        let activeSignal = lease.signal;

        if (signal !== undefined) {
          activeSignal = AbortSignal.any([signal, lease.signal]);
        }

        try {
          activeSignal.throwIfAborted();
          // A grant can arrive after its lease expired or another engine took over.
          await currentEpoch();
          activeSignal.throwIfAborted();

          return await effect(activeSignal, lease.epoch);
        } finally {
          held.epoch = null;

          await releaseSlot(slot, lease.epoch);
        }
      },
    });
  }

  return { run, currentEpoch };
}
