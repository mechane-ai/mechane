import { isTransientRuntimeError } from './failure.ts';
import { charge, sessionListCost } from './gateway.ts';
import type { RawUsage } from './gateway.ts';
import type { ModelOffer } from './offers.ts';
import type { ManagedRequest, ModelGatewayControlStore } from './provider-types.ts';

type UsageStore = Pick<ModelGatewayControlStore, 'markManagedUsageUnconfirmed' | 'settleProviderAttempt'>;
type UsageReceipt = {
  readonly owner: ManagedRequest;
  readonly identity: Parameters<UsageStore['markManagedUsageUnconfirmed']>[0];
  readonly offer: ModelOffer;
  readonly usage: RawUsage | null;
};

function receiptWrite({ identity, offer, usage }: UsageReceipt) {
  const actualMicros = charge(offer, usage);

  if (usage === null || actualMicros === null) {
    return (store: UsageStore) => store.markManagedUsageUnconfirmed(identity);
  }

  const receipt = {
    ...identity,
    actualMicros,
    upstreamUsage: usage,
    listCostPicodollars: sessionListCost(offer, usage),
  };

  return (store: UsageStore) => store.settleProviderAttempt(receipt);
}

export async function persistUsage(receipt: UsageReceipt): Promise<void> {
  const write = receiptWrite(receipt);

  try {
    await receipt.owner.withControl(write);
  } catch (error) {
    if (!isTransientRuntimeError(error, 'receipt')) {
      throw error;
    }

    // An acknowledgement may be lost after commit. Reuse the same idempotent receipt on a fresh connection.
    await receipt.owner.withControl(write);
  }
}
