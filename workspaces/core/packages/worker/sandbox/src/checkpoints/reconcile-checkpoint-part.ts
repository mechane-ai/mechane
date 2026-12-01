import { checkpointArchiveSegment, WorkspaceStep } from '@mechane/sandbox-wire';
import { Option, Result } from 'effect';
import { WorkspaceTransferFailed } from '../errors.ts';
import { snapshotPartBytes } from '../workspace/snapshots/snapshot-part-bytes.ts';
import { workspacePartKey } from '../workspace/workspace-part-key.ts';
import { isCurrentCheckpoint } from './current-checkpoint.ts';
import type { ArchivedCheckpointInput } from './types.ts';

type ReconcileCheckpointPartInput = ArchivedCheckpointInput & { readonly part: number };

/** A successful upload may have lost its response before the cursor advanced. */
export async function reconcileCheckpointPart({
  checkpoint,
  archive,
  workspace,
  store,
  part,
}: ReconcileCheckpointPartInput): Promise<boolean> {
  const { generation, parent } = checkpoint;
  const selectedPart = Option.some(part);
  const key = workspacePartKey({ owner: workspace.owner, generation, part: selectedPart });
  const found = await workspace.bucket.head(key);
  const object = Option.fromNullishOr(found);

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return false;
  }

  if (Option.isNone(object)) {
    return false;
  }

  const expected = snapshotPartBytes({ snapshot: { generation, parent, archive }, part });

  const metadata = Option.fromNullishOr(object.value.customMetadata);
  const digest = Option.map(metadata, (value) => value['archiveSha256']);

  const segment = checkpointArchiveSegment({ archive });

  if (object.value.size !== expected || !Option.contains(digest, segment.sha256)) {
    const cause = new WorkspaceTransferFailed({
      generation,
      step: WorkspaceStep.Part,
      reason: 'stored archive part does not match its generation',
    });

    const failure = Result.fail(cause);

    Result.getOrThrow(failure);
  }

  return true;
}
