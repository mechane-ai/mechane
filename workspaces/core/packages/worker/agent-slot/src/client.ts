import { observeEventWithTimeout, waitForSignal } from '@mechane/utilities';
import { Duration, Schema } from 'effect';
import { SlotAcquireOutput, SlotAttention, SlotEpochOutput, SlotHeartbeatOutput } from './protocol.ts';
import type { ManagedIdentityLease, ManagedIdentitySlot, SlotAttemptInput } from './protocol.ts';
import { slotTransport, SlotTransportFailure } from './transport.ts';
import type { SlotClientInput } from './transport.ts';

const HEARTBEAT_INTERVAL = Duration.millis(15_000);
const WAIT_FALLBACK_POLL = Duration.millis(1000);
const CLAIM_MAX_CONSECUTIVE_FAILURES = 3;

type SessionSlotInput = {
  readonly holderId: string;
  readonly sessionId: string;
  readonly doName: string;
  readonly generation: number;
  readonly wakes: EventTarget;
  readonly reportFailure: (failure: unknown) => void;
};

/** Creates a typed client for one agent's `AgentSlotObject` Durable Object. */
export function createAgentSlotClient(input: SlotClientInput) {
  const call = slotTransport(input);

  async function attention(): Promise<SlotAttention> {
    return await call('attention', {}, SlotAttention);
  }

  async function remove(holderId: string): Promise<void> {
    await call('remove', { holderId }, Schema.Null);
  }

  async function recoverInstance(holderId: string, generation: number): Promise<void> {
    await call('register', { holderId, generation }, Schema.Null);
  }

  function forSession({
    holderId,
    sessionId,
    doName,
    generation,
    wakes,
    reportFailure,
  }: SessionSlotInput): ManagedIdentitySlot {
    const instanceId = String(generation);
    const leaseState: {
      mode: 'available' | 'waiting' | 'held';
      attempt: number;
      epoch: number | null;
      heartbeatStop: AbortController | null;
      leaseLost: AbortController | null;
    } = { mode: 'available', attempt: 0, epoch: null, heartbeatStop: null, leaseLost: null };

    function isLeaseActive(leaseEpoch: number, stop: AbortSignal): boolean {
      return !stop.aborted && leaseState.mode === 'held' && leaseState.epoch === leaseEpoch;
    }

    function resetLease(): void {
      leaseState.heartbeatStop?.abort();

      leaseState.mode = 'available';
      leaseState.heartbeatStop = null;
      leaseState.epoch = null;
      leaseState.leaseLost = null;
    }

    function reportCleanupFailure(failure: unknown): void {
      try {
        reportFailure(failure);
      } catch {
        // A failed diagnostic must not change whether the caller retries the managed effect.
      }
    }

    async function runHeartbeatLoop(leaseEpoch: number, stop: AbortSignal): Promise<void> {
      while (isLeaseActive(leaseEpoch, stop)) {
        await waitForSignal({ span: HEARTBEAT_INTERVAL, stop });

        if (!isLeaseActive(leaseEpoch, stop)) {
          return;
        }

        try {
          const result = await call('heartbeat', { holderId, epoch: leaseEpoch, instanceId }, SlotHeartbeatOutput);

          if (result.status === 'lost' && isLeaseActive(leaseEpoch, stop)) {
            const failure = new Error('The agent lost its execution slot');

            leaseState.leaseLost?.abort(failure);

            return;
          }
        } catch {
          // Next heartbeat tick or authoritative epoch check will verify lease health.
        }
      }
    }

    function startHeartbeat(leaseEpoch: number): void {
      const controller = new AbortController();
      leaseState.heartbeatStop = controller;

      void runHeartbeatLoop(leaseEpoch, controller.signal);
    }

    async function waitForTurn(signal: AbortSignal, attempt: SlotAttemptInput): Promise<number> {
      let failures = 0;

      for (;;) {
        signal.throwIfAborted();
        const wake = observeEventWithTimeout({ source: wakes, type: 'wake', span: WAIT_FALLBACK_POLL, stop: signal });

        try {
          try {
            const result = await call('claim', { ...attempt, sessionId, doName }, SlotAcquireOutput);
            signal.throwIfAborted();

            if (result.status === 'granted') {
              return result.epoch;
            }

            failures = 0;
          } catch (cause) {
            signal.throwIfAborted();
            failures += 1;

            if (!(cause instanceof SlotTransportFailure) || failures >= CLAIM_MAX_CONSECUTIVE_FAILURES) {
              throw cause;
            }
          }

          await wake.observed;
        } finally {
          wake.dispose();
        }
      }
    }

    async function acquire(signal: AbortSignal = new AbortController().signal): Promise<ManagedIdentityLease> {
      signal.throwIfAborted();

      if (leaseState.mode !== 'available') {
        throw new Error('A managed effect already holds or awaits this slot');
      }

      leaseState.mode = 'waiting';
      leaseState.attempt += 1;

      const attempt = { holderId, generation, attempt: leaseState.attempt };

      try {
        const granted = await waitForTurn(signal, attempt);
        const leaseLost = new AbortController();

        leaseState.mode = 'held';
        leaseState.epoch = granted;
        leaseState.leaseLost = leaseLost;

        startHeartbeat(granted);

        return { epoch: granted, signal: leaseLost.signal };
      } catch (cause) {
        try {
          await call('withdraw', attempt, Schema.Null);
        } catch (cancelError) {
          reportCleanupFailure(cancelError);
        } finally {
          resetLease();
        }

        throw cause;
      }
    }

    async function epoch(): Promise<number | null> {
      if (leaseState.leaseLost?.signal.aborted === true) {
        return null;
      }

      const result = await call('epoch', { holderId }, SlotEpochOutput);

      return result.epoch;
    }

    async function release(expectedEpoch: number): Promise<void> {
      if (leaseState.epoch === expectedEpoch) {
        resetLease();
      }

      try {
        await call('release', { holderId, expectedEpoch }, Schema.Null);
      } catch (releaseError) {
        if (!(releaseError instanceof SlotTransportFailure)) {
          throw releaseError;
        }

        reportCleanupFailure(releaseError);
      }
    }

    return { acquire, epoch, release };
  }

  return { attention, remove, recoverInstance, forSession };
}
