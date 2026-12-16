import { BYTES_PER_MEBIBYTE } from '@mechane/records';
import type { WorkspaceArchiveBaseline, WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import {
  CheckpointFailureClass,
  sameWorkspaceBaseline,
  WORKSPACE_DIFFERENTIAL_MAX_BYTES,
  WorkspaceStep,
} from '@mechane/sandbox-wire';
import { Array, Effect, Option } from 'effect';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { archivePartName } from '../archive-files/archive-part-name.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { archiveFileFailure } from './archive-file-failure.ts';
import { WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { incrementalCutoff, inventoryWorkspace } from './incremental-inventory.ts';
import type { WorkspaceInventory } from './incremental-inventory.ts';
import { splitArchive } from './split-archive.ts';
import type { ArchiveCapture } from './types.ts';
import { writeWorkspaceArchive } from './write-workspace-archive.ts';

const CURSOR_MAX_BYTES = 16 * BYTES_PER_MEBIBYTE;
const CURSOR_FILE = 'tar.snapshot';

type ArchivedBaseline = { readonly identity: WorkspaceArchiveBaseline; readonly inventory: WorkspaceInventory } & (
  | CapturedBaseline
  | RestoredBaseline
);

type CapturedBaseline = { readonly cursor: Buffer; readonly cutoff: bigint };

type RestoredBaseline = { readonly differential: Buffer };

export type ArchiveBaselineCache = {
  readonly read: () => Option.Option<ArchivedBaseline>;
  readonly clear: () => void;
  readonly save: (baseline: ArchivedBaseline) => void;
};

export function makeArchiveBaselineCache(): ArchiveBaselineCache {
  const state = { baseline: Option.none<ArchivedBaseline>() };

  const save: ArchiveBaselineCache['save'] = (baseline) => {
    state.baseline = Option.some(baseline);
  };

  const clear: ArchiveBaselineCache['clear'] = () => {
    state.baseline = Option.none();
  };

  return { read: () => state.baseline, save, clear };
}

type IncrementalArchiveInput = WorkspaceFilesInput & {
  readonly baseline: Option.Option<WorkspaceArchiveBaseline>;
  readonly baselineCache: ArchiveBaselineCache;
};

/** Every differential describes the current frozen home relative to the named immutable full archive. */
export const captureIncrementalArchive = Effect.fn('captureIncrementalArchive')(function* (
  input: IncrementalArchiveInput,
): Effect.fn.Return<ArchiveCapture, WorkspaceFailed> {
  const { generation, folder, baseline, baselineCache } = input;
  const cursorPath = workspaceFilePath({ folder, generation, file: CURSOR_FILE });
  const snapshotFile = Option.some(cursorPath);
  const saved = baselineCache.read();
  const verified = yield* verifyBaseline({ input, saved });

  if (Option.isSome(baseline) && Option.isSome(verified)) {
    const { saved: matching, inventoryBytes } = verified.value;
    const capture = yield* captureDifferential({ input, cursorPath, saved: matching });
    const differential = capture.archive;

    if (differential.bytes <= WORKSPACE_DIFFERENTIAL_MAX_BYTES) {
      return { ...capture, inventoryBytes, archive: { baseline: baseline.value, differential } };
    }

    // No part is visible to the Worker until this job publishes its final metadata.
    const parts = Array.range(0, differential.parts - 1);

    for (const part of parts) {
      const file = archivePartName({ part });
      const path = workspaceFilePath({ folder, generation, file });

      yield* Effect.tryPromise({
        try: () => rm(path),
        catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
      });
    }
  }

  yield* Effect.tryPromise({
    try: () => rm(cursorPath, { force: true }),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  });

  const capture = yield* writeWorkspaceArchive({ ...input, snapshotFile });

  yield* rememberBaseline({ input, archive: capture.archive, cursorPath });

  return capture;
});

type RememberBaselineInput = {
  readonly input: IncrementalArchiveInput;
  readonly archive: WorkspaceArchiveSegment;
  readonly cursorPath: string;
};

const rememberBaseline = Effect.fn('rememberBaseline')(function* ({
  input,
  archive,
  cursorPath,
}: RememberBaselineInput): Effect.fn.Return<void, WorkspaceFailed> {
  const { generation, baselineCache } = input;

  const metadata = yield* Effect.tryPromise({
    try: () => stat(cursorPath),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  });

  if (metadata.size > CURSOR_MAX_BYTES) {
    return;
  }

  const cursor = yield* Effect.tryPromise({
    try: () => readFile(cursorPath),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  });

  const cutoff = incrementalCutoff({ cursor });

  if (Option.isNone(cutoff)) {
    return;
  }

  const check = Option.none();
  const inventory = yield* scanInventory({ input, check });

  if (Option.isSome(inventory)) {
    // The Worker must name this exact committed generation before a later save can reuse its cursor.
    baselineCache.save({
      identity: { generation, ...archive },
      cursor,
      cutoff: cutoff.value,
      inventory: inventory.value,
    });
  }
});

type CaptureDifferentialInput = {
  readonly input: IncrementalArchiveInput;
  readonly saved: ArchivedBaseline;
  readonly cursorPath: string;
};

const captureDifferential = Effect.fn('captureDifferential')(function* ({
  input,
  saved,
  cursorPath,
}: CaptureDifferentialInput): Effect.fn.Return<ArchiveCapture<WorkspaceArchiveSegment>, WorkspaceFailed> {
  const { generation, folder } = input;

  if ('differential' in saved) {
    const chunks = [saved.differential];

    const archive = yield* Effect.tryPromise({
      try: (signal) => splitArchive({ folder, generation, chunks, signal }),
      catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
    });

    return { archive };
  }

  yield* Effect.tryPromise({
    try: () => writeFile(cursorPath, saved.cursor),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  });

  const snapshotFile = Option.some(cursorPath);

  return yield* writeWorkspaceArchive({ ...input, snapshotFile });
});

type VerifyBaselineInput = { readonly input: IncrementalArchiveInput; readonly saved: Option.Option<ArchivedBaseline> };
type VerifiedBaseline = {
  readonly saved: ArchivedBaseline;
  readonly inventoryBytes: WorkspaceInventory['payloadBytes'];
};

const verifyBaseline = Effect.fn('verifyBaseline')(function* ({
  input,
  saved,
}: VerifyBaselineInput): Effect.fn.Return<Option.Option<VerifiedBaseline>, WorkspaceFailed> {
  const { baseline } = input;

  if (Option.isNone(baseline) || Option.isNone(saved)) {
    return Option.none();
  }

  const { identity, inventory } = saved.value;
  let cutoff = Option.none<bigint>();

  if ('cursor' in saved.value) {
    cutoff = Option.some(saved.value.cutoff);
  }

  const expected = baseline.value;

  if (!sameWorkspaceBaseline({ expected, observed: identity })) {
    return Option.none();
  }

  const check = Option.some({ inventory: inventory.fingerprints, cutoff });
  const verified = yield* scanInventory({ input, check });

  return Option.map(verified, ({ payloadBytes }) => ({ saved: saved.value, inventoryBytes: payloadBytes }));
});

type ScanInventoryInput = {
  readonly input: IncrementalArchiveInput;
  readonly check: Parameters<typeof inventoryWorkspace>[0]['check'];
};

const scanInventory = Effect.fn('scanInventory')(function* ({
  input,
  check,
}: ScanInventoryInput): Effect.fn.Return<Option.Option<WorkspaceInventory>, WorkspaceFailed> {
  const { generation, settings } = input;

  return yield* Effect.tryPromise({
    try: (signal) => inventoryWorkspace({ home: settings.home, check, signal }),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  }).pipe(
    Effect.timeoutOrElse({
      duration: WORKSPACE_TRANSFER_TIMEOUT,
      orElse: () =>
        new WorkspaceFailed({
          generation,
          step: WorkspaceStep.Archive,
          evidence: { failureClass: CheckpointFailureClass.Timeout },
          reason: 'workspace inventory exceeded its deadline',
        }),
    }),
  );
});
