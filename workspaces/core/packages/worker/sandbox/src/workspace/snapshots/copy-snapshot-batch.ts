import type { WorkspaceRestoration, WorkspaceSnapshot } from '@mechane/sandbox-store';
import { workspaceRestoreSize } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Array, Result } from 'effect';
import type { DateTime } from 'effect';
import { WORKSPACE_RESTORE_CONCURRENT_PARTS } from '../../constants.ts';
import type { GuestConnection, WorkspaceProviderStepInput } from '../../types.ts';
import { copySnapshotPart } from './copy-snapshot-part.ts';
import { beginRestoreBatch, isCurrentRestoration } from './current-restoration.ts';

type CopySnapshotBatchInput = Pick<WorkspaceProviderStepInput, 'store' | 'workspace'> & {
  readonly guest: GuestConnection;
  readonly snapshot: WorkspaceSnapshot;
  readonly restoration: WorkspaceRestoration;
  readonly deadline: DateTime.Utc;
};

/** Advances only a complete batch; failed or superseded work leaves the original cursor intact. */
export async function copySnapshotBatch({
  store,
  workspace,
  guest,
  snapshot,
  restoration,
  deadline,
}: CopySnapshotBatchInput): Promise<void> {
  if (!isCurrentRestoration({ store, restoration })) {
    return;
  }

  const { parts: restoreParts } = workspaceRestoreSize({ archive: snapshot.archive });
  const nextPart = Math.min(restoration.part + WORKSPACE_RESTORE_CONCURRENT_PARTS, restoreParts);
  const parts = Array.range(restoration.part, nextPart - 1);
  const batch = beginRestoreBatch({ store, restoration });

  const pending = parts.map((part) =>
    copySnapshotPart({ store, workspace, guest, snapshot, ...batch, part, deadline }),
  );

  const captured = pending.map((promise) => capturePromise({ promise }));
  const settled = await Promise.all(captured);
  const copied = settled.map(Result.getOrThrow);
  const isComplete = copied.every(Boolean);

  if (!isCurrentRestoration({ store, restoration: batch.restoration })) {
    return;
  }

  if (isComplete && nextPart === restoreParts) {
    store.saveRestoration({ ...batch.restoration, part: nextPart });

    return;
  }

  if (isComplete) {
    store.saveRestoration({ ...restoration, part: nextPart });
  } else if (!batch.canReplay) {
    store.saveRestoration(restoration);
  }
}
