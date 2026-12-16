import { HttpStatusCode } from '@mechane/records';
import { AllocationPhase, managedAllocationStore } from '@mechane/sandbox-store';
import type { ManagedWorkerClaimWire } from '@mechane/sandbox-wire';
import { serialCalls } from '@mechane/utilities';
import { Option, Schema } from 'effect';
import { createHash } from 'node:crypto';

type Generation = { readonly generation: number };
type ScopedEffect<T> = Generation & { readonly run: () => Promise<T> };
type WorkerClaim = { readonly claim: ManagedWorkerClaimWire; readonly isToolDurabilityEnforced: boolean };
type StartClaim = Generation & WorkerClaim;
type WorkerObservation = StartClaim & { readonly canRetryHandoff: boolean };
type GuestHandoff = StartClaim & { readonly beforeHandoff: () => Promise<void> };

type MachineLifecycle = {
  readonly storage: Pick<DurableObjectStorage, 'get' | 'put'>;
  readonly start: (input: GuestHandoff) => Promise<number>;
  readonly observed: (input: WorkerObservation) => Promise<number>;
  readonly touch: () => Promise<number>;
  readonly release: () => Promise<boolean>;
  readonly destroy: () => Promise<boolean>;
};

export class ManagedAllocationInactive extends Schema.TaggedError<ManagedAllocationInactive>()(
  'ManagedAllocationInactive',
  {},
) {
  override readonly message = 'Managed sandbox allocation is inactive';
}

/** Persist the generation before touching compute. A delayed launch cannot revive a released reservation. */
export function createManagedMachineController(lifecycle: MachineLifecycle) {
  const calls = serialCalls();
  const allocation = managedAllocationStore({ storage: lifecycle.storage });

  type Current = Awaited<ReturnType<typeof allocation.read>>;

  async function changeAllocation<T>(apply: (current: Current) => Promise<T>): Promise<T> {
    return await calls.run({
      run: async () => {
        const current = await allocation.read();

        return await apply(current);
      },
    });
  }

  function hasState(current: Current, generation: number, expected: AllocationPhase): boolean {
    return Option.exists(current, (held) => held.generation === generation && held.state === expected);
  }

  async function withState<T>(expected: AllocationPhase, { generation, run }: ScopedEffect<T>): Promise<T> {
    return await changeAllocation(async (current) => {
      if (!hasState(current, generation, expected)) {
        throw new ManagedAllocationInactive();
      }

      return await run();
    });
  }

  return {
    async isActive({ generation }: Generation): Promise<boolean> {
      const current = await allocation.read();

      return hasState(current, generation, AllocationPhase.Active);
    },
    withActive: async <T>(effect: ScopedEffect<T>): Promise<T> => await withState(AllocationPhase.Active, effect),
    withRelease: async <T>(effect: ScopedEffect<T>): Promise<T> => await withState(AllocationPhase.Releasing, effect),
    async start(input: StartClaim): Promise<number> {
      const { generation } = input;
      const fingerprint = createHash('sha256').update(input.claim.workSecret).digest('hex');

      return await changeAllocation(async (current) => {
        let isDurabilityNegotiated = input.isToolDurabilityEnforced;

        if (Option.isSome(current)) {
          const held = current.value;

          if (held.state === AllocationPhase.Active && held.generation === generation) {
            if (held.fingerprint !== undefined && held.fingerprint !== fingerprint) {
              return HttpStatusCode.Conflict;
            }

            return await lifecycle.observed({
              ...input,
              canRetryHandoff: held.fingerprint === fingerprint,
              isToolDurabilityEnforced: held.isToolDurabilityEnforced === true,
            });
          }

          const matchesFingerprint = held.fingerprint === undefined || held.fingerprint === fingerprint;

          const repeated =
            held.state === AllocationPhase.Preparing && held.generation === generation && matchesFingerprint;

          const next = held.state === AllocationPhase.Released && held.generation < generation;

          if (!repeated && !next) {
            return HttpStatusCode.Conflict;
          }

          if (repeated) {
            isDurabilityNegotiated = held.isToolDurabilityEnforced === true;
          }
        }

        const reservation = { generation, fingerprint, isToolDurabilityEnforced: isDurabilityNegotiated };
        await allocation.save({ ...reservation, state: AllocationPhase.Preparing });

        async function beforeHandoff(): Promise<void> {
          await allocation.save({ ...reservation, state: AllocationPhase.Active });
        }

        return await lifecycle.start({ ...input, beforeHandoff, isToolDurabilityEnforced: isDurabilityNegotiated });
      });
    },
    async touch({ generation }: Generation): Promise<number> {
      return await changeAllocation(async (current) => {
        if (!hasState(current, generation, AllocationPhase.Active)) {
          return HttpStatusCode.Conflict;
        }

        return await lifecycle.touch();
      });
    },
    async release({ generation }: Generation): Promise<number> {
      return await changeAllocation(async (current) => {
        if (Option.isSome(current)) {
          const held = current.value;

          if (held.state === AllocationPhase.Retired || held.generation > generation) {
            return HttpStatusCode.NoContent;
          }

          const newerRequest = held.generation < generation && held.state !== AllocationPhase.Released;

          if (held.state === AllocationPhase.Retiring || newerRequest) {
            return HttpStatusCode.Conflict;
          }

          if (held.generation === generation && held.state === AllocationPhase.Released) {
            return HttpStatusCode.NoContent;
          }
        }

        await allocation.save({ generation, state: AllocationPhase.Releasing });

        if (!(await lifecycle.release())) {
          return HttpStatusCode.Unavailable;
        }

        await allocation.save({ generation, state: AllocationPhase.Released });

        return HttpStatusCode.NoContent;
      });
    },
    async destroy(): Promise<number> {
      return await changeAllocation(async (current) => {
        if (Option.exists(current, (held) => held.state === AllocationPhase.Retired)) {
          return HttpStatusCode.NoContent;
        }

        const generation = Option.match(current, { onNone: () => 0, onSome: (held) => held.generation });

        await allocation.save({ generation, state: AllocationPhase.Retiring });

        if (!(await lifecycle.destroy())) {
          return HttpStatusCode.Accepted;
        }

        await allocation.save({ generation, state: AllocationPhase.Retired });

        return HttpStatusCode.NoContent;
      });
    },
  };
}
