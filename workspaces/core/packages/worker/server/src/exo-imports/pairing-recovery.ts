import type { ControlStore } from '@mechane/control-store';
import { reportRecoveryFailure } from '../http/failure.ts';
import type { ExoImportKeys } from '../settings/server.ts';
import { pairingStatus } from './handoff.ts';

type Wakes = ControlStore['managed']['exoWakes'];
type Recovery = {
  readonly keys: ExoImportKeys | null;
  readonly wakes: Pick<Wakes, 'claimPairings' | 'resolvePairings'>;
};
type Reconciliation = {
  readonly keys: ExoImportKeys;
  readonly wakes: Pick<Wakes, 'resolvePairings'>;
  readonly pending: Awaited<ReturnType<Wakes['pendingPairings']>>;
};

export async function recoverPairings({ keys, wakes }: Recovery) {
  if (keys === null) return;

  const pending = await wakes.claimPairings();

  await reconcilePairings({ keys, wakes, pending });
}

export async function reconcilePairings({ keys, wakes, pending }: Reconciliation) {
  const groups = Map.groupBy(pending, (row) => row.exoWorkspaceId);

  await Promise.all(
    [...groups].map(async ([exoWorkspaceId, rows]) => {
      const grantIds = rows.map((row) => row.grantId);

      try {
        const result = await pairingStatus({ keys, exoWorkspaceId, grantIds });

        await wakes.resolvePairings(result);
      } catch (failure) {
        // Uncertain delivery may have succeeded. Leave the grant for the next recovery pass.
        reportRecoveryFailure('exo-pairings', failure);
      }
    }),
  );
}
