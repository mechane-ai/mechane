import type { WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import { SANDBOX_ARCHIVE_PART_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect } from 'effect';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceRestoreInput } from '../types.ts';

export type ReadRestorePart = (part: number) => Effect.Effect<Uint8Array, WorkspaceFailed>;

type ValidatedWorkspacePartInput = Pick<WorkspaceRestoreInput, 'generation'> & {
  readonly readPart: ReadRestorePart;
  readonly archive: WorkspaceArchiveSegment;
  readonly part: number;
  readonly firstPart: number;
};

/** Reads a restore part and checks its exact expected byte count. */
export const validatedWorkspacePart = Effect.fn('validatedWorkspacePart')(function* ({
  readPart,
  generation,
  archive,
  part,
  firstPart,
}: ValidatedWorkspacePartInput): Effect.fn.Return<Uint8Array, WorkspaceFailed> {
  const body = yield* readPart(firstPart + part);
  const expected = Math.min(SANDBOX_ARCHIVE_PART_BYTES, archive.bytes - part * SANDBOX_ARCHIVE_PART_BYTES);

  if (body.byteLength !== expected) {
    return yield* new WorkspaceFailed({
      generation,
      step: WorkspaceStep.Restore,
      reason: 'archive part has the wrong byte count',
    });
  }

  return body;
});
