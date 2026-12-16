import type { WorkspaceArchiveRequest } from '@mechane/sandbox-wire';
import { ArchiveMode, CheckpointFailureClass, GuestScope } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import type { Scope } from 'effect';
import { mkdir } from 'node:fs/promises';
import { WorkspaceFailed } from '../errors.ts';
import { freezeWorkspace } from '../quiescence/freeze-workspace.ts';
import type { FreezeInput, FreezeLease } from '../quiescence/freeze.types.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { archiveFileFailure } from './archive-file-failure.ts';
import type { ArchiveBaselineCache } from './capture-incremental-archive.ts';
import { captureIncrementalArchive } from './capture-incremental-archive.ts';
import type { ArchiveCapture } from './types.ts';
import { writeWorkspaceArchive } from './write-workspace-archive.ts';

export type ArchiveWorkspaceInput = FreezeInput & {
  readonly archiveMode: ArchiveMode;
  readonly baselineCache: ArchiveBaselineCache;
  readonly incremental: WorkspaceArchiveRequest['incremental'];
  readonly retainFreeze: (lease: FreezeLease) => void;
};

/** Snapshot writers resume after the stable local copy; a successful drain retains its lease until release. */
export const archiveWorkspace = Effect.fn('archiveWorkspace')(function* (
  input: ArchiveWorkspaceInput,
): Effect.fn.Return<ArchiveCapture, WorkspaceFailed, Scope.Scope> {
  const { generation, folder } = input;
  const directory = workspaceFilePath({ folder, generation, file: '' });

  yield* Effect.tryPromise({
    try: () => mkdir(directory, { recursive: true }),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  });

  const lease = yield* freezeWorkspace(input).pipe(
    Effect.mapError(
      ({ step, reason }) =>
        new WorkspaceFailed({
          generation,
          step,
          reason,
          evidence: { failureClass: CheckpointFailureClass.WriterFreeze },
        }),
    ),
  );

  const capture = yield* captureArchive(input);

  if (input.archiveMode === ArchiveMode.Drain) {
    lease.retain();
    input.retainFreeze(lease);
  }

  return capture;
}, Effect.scoped);

const INCREMENTAL_MODES: ReadonlySet<ArchiveMode> = new Set([ArchiveMode.InstalledTool, ArchiveMode.Drain]);

const captureArchive = Effect.fn('captureArchive')(function* (
  input: ArchiveWorkspaceInput,
): Effect.fn.Return<ArchiveCapture, WorkspaceFailed> {
  if (
    INCREMENTAL_MODES.has(input.archiveMode) &&
    input.settings.scope === GuestScope.Container &&
    Option.isSome(input.incremental)
  ) {
    return yield* captureIncrementalArchive({ ...input, baseline: input.incremental.value.baseline });
  }

  const snapshotFile = Option.none();

  return yield* writeWorkspaceArchive({ ...input, snapshotFile });
});
