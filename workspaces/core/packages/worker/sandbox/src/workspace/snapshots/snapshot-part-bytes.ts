import type { WorkspaceManifest } from '@mechane/sandbox-store';
import { checkpointArchiveSegment, SANDBOX_ARCHIVE_PART_BYTES } from '@mechane/sandbox-wire';

type SnapshotPartInput = { readonly snapshot: WorkspaceManifest; readonly part: number };

/** The exact expected byte count of a committed archive part, including the shorter final part. */
export function snapshotPartBytes({ snapshot, part }: SnapshotPartInput): number {
  const segment = checkpointArchiveSegment({ archive: snapshot.archive });

  return Math.min(SANDBOX_ARCHIVE_PART_BYTES, segment.bytes - part * SANDBOX_ARCHIVE_PART_BYTES);
}
