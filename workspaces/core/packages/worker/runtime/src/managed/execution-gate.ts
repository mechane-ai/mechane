import type { ManagedIdentitySlot } from '@mechane/agent-slot';
import { serialCalls } from '@mechane/utilities';

export type ExclusiveEffect = <T>(
  signal: AbortSignal | undefined,
  effect: (leaseSignal: AbortSignal) => Promise<T>,
) => Promise<T>;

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

          return await effect(activeSignal, lease.epoch);
        } finally {
          held.epoch = null;

          await slot.release(lease.epoch);
        }
      },
    });
  }

  return { run, currentEpoch };
}
