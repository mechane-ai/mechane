import { isTransientRuntimeError } from './failure.ts';
import { charge, sessionListCost } from './gateway.ts';
import type { RawUsage } from './gateway.ts';
import type { ModelOffer } from './offers.ts';
import type {
  Attempt,
  ManagedExecution,
  ManagedRequest,
  ModelGatewayControlStore,
  ProviderReceipt,
} from './provider-types.ts';

type LedgerWrite<T> = (store: ModelGatewayControlStore) => Promise<T>;
type WithControl = ManagedRequest['withControl'];
type UsageReceipt = {
  readonly owner: ManagedRequest;
  readonly identity: Attempt;
  readonly offer: ModelOffer;
  readonly usage: RawUsage | null;
};

// A transient failure can hide a committed write. Only idempotent ledger operations can be repeated.
async function firstWrite<T extends object>(withControl: WithControl, write: LedgerWrite<T>): Promise<T | undefined> {
  try {
    return await withControl(write);
  } catch (error) {
    if (!isTransientRuntimeError(error, 'receipt')) {
      throw error;
    }

    return undefined;
  }
}

async function apply(store: ModelGatewayControlStore, receipt: ProviderReceipt) {
  switch (receipt.kind) {
    case 'settled':
      return await store.settleProviderAttempt(receipt.attempt);
    case 'unconfirmed':
      return await store.markManagedUsageUnconfirmed(receipt.attempt);
    case 'unsent':
      return await store.releaseUnsentManagedDispatch(receipt.attempt);
    case 'unused': {
      const current = await store.getProviderAttempt(receipt.attempt);

      if (current?.state === 'reserved') {
        return await store.releaseUnusedProviderAttempt(receipt.attempt);
      }

      return {};
    }
  }
}

export async function applyProviderReceipt(withControl: WithControl, receipt: ProviderReceipt): Promise<void> {
  function write(store: ModelGatewayControlStore) {
    return apply(store, receipt);
  }

  if ((await firstWrite(withControl, write)) === undefined) {
    await withControl(write);
  }
}

type ReserveAttemptInput = {
  readonly owner: ManagedRequest;
  readonly identity: Attempt;
  readonly execution: ManagedExecution;
  readonly offer: ModelOffer;
  readonly reservedMicros: number;
};

export async function reserveAttempt({
  owner,
  identity,
  execution,
  offer,
  reservedMicros,
}: ReserveAttemptInput): Promise<string | undefined> {
  const request = {
    ...identity,
    activationId: execution.activationId,
    generationTaskId: execution.eventId,
    provider: 'mechane',
    model: offer.id,
    reservedMicros,
    managed: { sessionId: execution.sessionId, threadId: execution.threadId },
  };

  function write(store: ModelGatewayControlStore) {
    return store.reserveManagedProviderAttempt(request);
  }

  await owner.journal.begin(identity);

  try {
    const initial = await firstWrite(owner.withControl, write);
    const receipt = initial ?? (await owner.withControl(write));
    const ownsReservation = receipt.wasCreated || initial === undefined;

    if (receipt.status === 'admitted' && ownsReservation && receipt.attempt.state === 'reserved') {
      return undefined;
    }

    await owner.journal.discard(identity.id);

    return receipt.status === 'refused' ? receipt.reason : 'model_reservation_failed';
  } catch (error) {
    // The database may have committed before its caller lost the reply.
    await owner.journal.record({ kind: 'unused', attempt: identity });

    throw error;
  }
}

export async function releaseUnsent(owner: ManagedRequest, identity: Attempt): Promise<void> {
  await owner.journal.record({ kind: 'unsent', attempt: identity });
}

export async function persistUsage({ owner, identity, offer, usage }: UsageReceipt): Promise<void> {
  const actualMicros = charge(offer, usage);

  if (usage === null || actualMicros === null) {
    await owner.journal.record({ kind: 'unconfirmed', attempt: identity });

    return;
  }

  const attempt = {
    ...identity,
    actualMicros,
    upstreamUsage: usage,
    listCostPicodollars: sessionListCost(offer, usage),
  };

  await owner.journal.record({ kind: 'settled', attempt });
}
