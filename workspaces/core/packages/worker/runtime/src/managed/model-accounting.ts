import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';
import { applyProviderReceipt } from '@mechane/model-gateway';
import type { ManagedRequest, ProviderJournal, ProviderReceipt } from '@mechane/model-gateway';
import { serialCalls } from '@mechane/utilities';

type Identity = Parameters<ProviderJournal['begin']>[0];
type Reservation = { readonly kind: 'reserving'; readonly attempt: Identity };
type Entry = Reservation | ProviderReceipt;
type Owner = {
  readonly harness: () => Harness;
  readonly withControl: ManagedRequest['withControl'];
  readonly workspaceId: string;
};

// Native generation and tool assessment share one execution gate. Never let a later
// request overwrite the last receipt, even after Pi has retired the original task.
const Pending = defineDoc<{ readonly receipt: Entry | null }>({
  kind: 'managed.provider-accounting',
  scope: 'session',
  version: 1,
  initial: () => ({ receipt: null }),
  checkpointWhen: () => true,
});

type Expected = { readonly id: string; readonly kind: Entry['kind'] };

async function replace(harness: Harness, previous: Expected | null, next: Entry | null) {
  await harness.commit(async (transaction) => {
    const state = await transaction.doc(Pending);

    if (state.receipt?.attempt.id !== previous?.id || state.receipt?.kind !== previous?.kind) {
      throw new Error('The pending provider receipt changed');
    }

    state.receipt = next;
  }, BACKGROUND_CONTEXT);
}

async function deliver(owner: Owner, receipt: Entry) {
  if (receipt.attempt.workspaceId !== owner.workspaceId) {
    throw new Error('The provider receipt belongs to another workspace');
  }

  // A cold reservation is only safe to release while the ledger still says reserved.
  const write: ProviderReceipt = receipt.kind === 'reserving' ? { kind: 'unused', attempt: receipt.attempt } : receipt;

  await applyProviderReceipt(owner.withControl, write);
  await replace(owner.harness(), { id: receipt.attempt.id, kind: receipt.kind }, null);
}

export function managedModelAccounting(owner: Owner) {
  const calls = serialCalls();

  async function flush(mode: 'idle' | 'opening' | 'erasing' = 'idle') {
    const pending = await owner.harness().snapshot(Pending, BACKGROUND_CONTEXT);
    const receipt = pending?.receipt;

    if (receipt?.kind === 'reserving' && mode === 'erasing') {
      throw new Error('The active provider request must finish before erasure');
    }

    if (receipt !== undefined && receipt !== null && (mode === 'opening' || receipt.kind !== 'reserving')) {
      await deliver(owner, receipt);
    }
  }

  const journal: ProviderJournal = {
    begin: (attempt) =>
      calls.run({
        run: async () => {
          await flush();
          await replace(owner.harness(), null, { kind: 'reserving', attempt });
        },
      }),
    discard: (id) => calls.run({ run: () => replace(owner.harness(), { kind: 'reserving', id }, null) }),
    record: (receipt) =>
      calls.run({
        run: async () => {
          await replace(owner.harness(), { kind: 'reserving', id: receipt.attempt.id }, receipt);
          await deliver(owner, receipt);
        },
      }),
  };

  return {
    journal,
    recover: () => calls.run({ run: () => flush('opening') }),
    flush: () => calls.run({ run: () => flush() }),
    beforeErase: () => calls.run({ run: () => flush('erasing') }),
  };
}
