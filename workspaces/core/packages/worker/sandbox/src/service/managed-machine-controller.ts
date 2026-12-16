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
  readonly providerScope: string | null;
  readonly ownsLegacyGuest: () => Promise<boolean>;
  readonly confirmsVacancy: () => Promise<boolean>;
  readonly release: () => Promise<number>;
  readonly destroy: (input: Generation) => Promise<boolean>;
};

export class ManagedAllocationInactive extends Schema.TaggedError<ManagedAllocationInactive>()(
  'ManagedAllocationInactive',
  {},
) {
  override readonly message = 'Managed sandbox allocation is inactive';
}

type AllocationStore = ReturnType<typeof managedAllocationStore>;
type Held = Parameters<AllocationStore['save']>[0];
type Current = Option.Option<Held>;
type Authority = { readonly lifecycle: MachineLifecycle; readonly allocation: AllocationStore };
type Release = Generation & { readonly isLaunchBound: boolean };

async function ownsProvider({ lifecycle, allocation }: Authority, held: Held): Promise<boolean> {
  const { providerScope } = lifecycle;

  if (held.providerScope !== undefined) {
    return held.providerScope === providerScope;
  }

  if (providerScope === null || !(await lifecycle.ownsLegacyGuest())) {
    return false;
  }

  // An alarm can finish the drain and remove the last live identity before the next release sweep.
  await allocation.save({ ...held, providerScope });

  return true;
}

function isSuccessor(held: Held, generation: number): boolean {
  return held.state === AllocationPhase.Released && held.generation < generation && held.isRecoveryRequired !== true;
}

async function startGeneration(authority: Authority, current: Current, input: StartClaim): Promise<number> {
  const { lifecycle, allocation } = authority;
  const { providerScope } = lifecycle;
  const { generation } = input;

  if (providerScope === null) {
    return HttpStatusCode.Conflict;
  }

  const fingerprint = createHash('sha256').update(input.claim.workSecret).digest('hex');
  let { isToolDurabilityEnforced } = input;

  if (Option.isSome(current)) {
    const held = current.value;

    if (held.providerScope !== undefined && held.providerScope !== providerScope) {
      return HttpStatusCode.Conflict;
    }

    if (!isSuccessor(held, generation)) {
      const matchesFingerprint = held.fingerprint === undefined || held.fingerprint === fingerprint;

      if (held.generation !== generation || !matchesFingerprint || !(await ownsProvider(authority, held))) {
        return HttpStatusCode.Conflict;
      }

      isToolDurabilityEnforced = held.isToolDurabilityEnforced === true;

      if (held.state === AllocationPhase.Active) {
        const canRetryHandoff = held.fingerprint === fingerprint;

        return await lifecycle.observed({ ...input, canRetryHandoff, isToolDurabilityEnforced });
      }

      if (held.state !== AllocationPhase.Preparing) {
        return HttpStatusCode.Conflict;
      }
    }
  }

  const reservation = { generation, providerScope, fingerprint, isToolDurabilityEnforced };

  await allocation.save({ ...reservation, state: AllocationPhase.Preparing });

  async function beforeHandoff(): Promise<void> {
    await allocation.save({ ...reservation, state: AllocationPhase.Active });
  }

  return await lifecycle.start({ ...input, beforeHandoff, isToolDurabilityEnforced });
}

async function retireUnstarted(authority: Authority, current: Current, input: Release): Promise<number> {
  const { lifecycle, allocation } = authority;
  const { generation, isLaunchBound } = input;
  const { providerScope } = lifecycle;

  if (!isLaunchBound || providerScope === null) {
    return HttpStatusCode.Conflict;
  }

  if (Option.isSome(current)) {
    const held = current.value;

    if (held.providerScope !== providerScope || !isSuccessor(held, generation)) {
      return HttpStatusCode.Conflict;
    }
  }

  if (!(await lifecycle.confirmsVacancy())) {
    return HttpStatusCode.Conflict;
  }

  // A lost launch request and a missing ledger cannot be distinguished. Keep the file decision local.
  const isRecoveryRequired = Option.isNone(current);

  await allocation.save({ generation, providerScope, state: AllocationPhase.Released, isRecoveryRequired });

  return isRecoveryRequired ? HttpStatusCode.Gone : HttpStatusCode.NoContent;
}

async function releaseGeneration(authority: Authority, current: Current, input: Release): Promise<number> {
  const { lifecycle, allocation } = authority;
  const { providerScope } = lifecycle;

  if (Option.isNone(current) || current.value.generation !== input.generation) {
    return await retireUnstarted(authority, current, input);
  }

  const held = current.value;
  if (providerScope === null) {
    return HttpStatusCode.Conflict;
  }

  if (held.state === AllocationPhase.Retiring || held.state === AllocationPhase.Retired) {
    if (held.providerScope !== providerScope) {
      return HttpStatusCode.Conflict;
    }

    return held.state === AllocationPhase.Retired ? HttpStatusCode.NoContent : HttpStatusCode.Accepted;
  }

  if (!(await ownsProvider(authority, held))) {
    return HttpStatusCode.Conflict;
  }

  if (held.state === AllocationPhase.Released) {
    return held.isRecoveryRequired === true ? HttpStatusCode.Gone : HttpStatusCode.NoContent;
  }

  if (held.state === AllocationPhase.Preparing && input.isLaunchBound && (await lifecycle.confirmsVacancy())) {
    await allocation.save({ ...held, providerScope, state: AllocationPhase.Released });

    return HttpStatusCode.NoContent;
  }

  const releasing = { ...held, providerScope, state: AllocationPhase.Releasing };

  await allocation.save(releasing);

  const status = await lifecycle.release();
  const isRecoveryRequired = status === HttpStatusCode.Gone;

  if (status === HttpStatusCode.NoContent || isRecoveryRequired) {
    await allocation.save({ ...releasing, state: AllocationPhase.Released, isRecoveryRequired });
  }

  return status;
}

/** Persist the generation before touching compute. A delayed launch cannot revive a released reservation. */
export function createManagedMachineController(lifecycle: MachineLifecycle) {
  const calls = serialCalls();
  const allocation = managedAllocationStore({ storage: lifecycle.storage });
  const authority = { lifecycle, allocation };

  async function changeAllocation<T>(apply: (current: Current) => Promise<T>): Promise<T> {
    return await calls.run({ run: async () => await apply(await allocation.read()) });
  }

  async function hasState(current: Current, generation: number, expected: AllocationPhase): Promise<boolean> {
    if (Option.isNone(current) || current.value.generation !== generation || current.value.state !== expected) {
      return false;
    }

    return await ownsProvider(authority, current.value);
  }

  async function withState<T>(expected: AllocationPhase, { generation, run }: ScopedEffect<T>): Promise<T> {
    return await changeAllocation(async (current) => {
      if (!(await hasState(current, generation, expected))) {
        throw new ManagedAllocationInactive();
      }

      return await run();
    });
  }

  return {
    providerScope: lifecycle.providerScope,
    async canObserveProvider(): Promise<boolean> {
      return await changeAllocation(async (current) => {
        return Option.isSome(current) && (await ownsProvider(authority, current.value));
      });
    },
    withActive: async <T>(effect: ScopedEffect<T>): Promise<T> => await withState(AllocationPhase.Active, effect),
    withRelease: async <T>(effect: ScopedEffect<T>): Promise<T> => await withState(AllocationPhase.Releasing, effect),
    async start(input: StartClaim): Promise<number> {
      return await changeAllocation((current) => startGeneration(authority, current, input));
    },
    async touch({ generation }: Generation): Promise<number> {
      return await changeAllocation(async (current) => {
        if (!(await hasState(current, generation, AllocationPhase.Active))) {
          return HttpStatusCode.Conflict;
        }

        return await lifecycle.touch();
      });
    },
    async release(input: Release): Promise<number> {
      return await changeAllocation((current) => releaseGeneration(authority, current, input));
    },
    async destroy(): Promise<number> {
      return await changeAllocation(async (current) => {
        const { providerScope } = lifecycle;

        if (providerScope === null) {
          return HttpStatusCode.Conflict;
        }

        if (Option.isSome(current)) {
          const held = current.value;

          if (held.state === AllocationPhase.Retired) {
            return held.providerScope === providerScope ? HttpStatusCode.NoContent : HttpStatusCode.Conflict;
          }

          if (!(await ownsProvider(authority, held))) {
            return HttpStatusCode.Conflict;
          }
        }

        const generation = Option.match(current, { onNone: () => 0, onSome: (held) => held.generation });
        const target = { generation, providerScope };

        await allocation.save({ ...target, state: AllocationPhase.Retiring });

        if (!(await lifecycle.destroy({ generation }))) {
          return HttpStatusCode.Accepted;
        }

        await allocation.save({ ...target, state: AllocationPhase.Retired });

        return HttpStatusCode.NoContent;
      });
    },
  };
}
