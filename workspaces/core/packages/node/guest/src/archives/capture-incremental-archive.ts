import { BYTES_PER_MEBIBYTE } from '@mechane/records';
import type { SandboxArchive, WorkspaceArchiveBaseline } from '@mechane/sandbox-wire';
import { sameWorkspaceBaseline, WORKSPACE_DIFFERENTIAL_MAX_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import { readFile, rm, stat, writeFile } from 'node:fs/promises';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { ARCHIVE_FILE, WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { incrementalCutoff, inventoryWorkspace } from './incremental-inventory.ts';
import type { WorkspaceInventory } from './incremental-inventory.ts';
import { splitArchive } from './split-archive.ts';
import { writeWorkspaceArchive } from './write-workspace-archive.ts';

const CURSOR_MAX_BYTES = 16 * BYTES_PER_MEBIBYTE;
const CURSOR_FILE = 'tar.snapshot';

type ArchivedBaseline = {
  readonly identity: WorkspaceArchiveBaseline;
  readonly cursor: Buffer;
  readonly cutoff: bigint;
  readonly inventory: WorkspaceInventory;
};

export type ArchiveBaselineCache = {
  readonly read: () => Option.Option<ArchivedBaseline>;
  readonly save: (baseline: ArchivedBaseline) => void;
};

export function makeArchiveBaselineCache(): ArchiveBaselineCache {
  const state = { baseline: Option.none<ArchivedBaseline>() };

  const save: ArchiveBaselineCache['save'] = (baseline) => {
    state.baseline = Option.some(baseline);
  };

  return { read: () => state.baseline, save };
}

type IncrementalArchiveInput = WorkspaceFilesInput & {
  readonly baseline: Option.Option<WorkspaceArchiveBaseline>;
  readonly baselineCache: ArchiveBaselineCache;
};

/** A differential reuses the in-memory cursor from the exact committed full baseline. */
export const captureIncrementalArchive = Effect.fn('captureIncrementalArchive')(function* (
  input: IncrementalArchiveInput,
): Effect.fn.Return<SandboxArchive, WorkspaceFailed> {
  const { generation, folder, baseline, baselineCache } = input;
  const cursorPath = workspaceFilePath({ folder, generation, file: CURSOR_FILE });
  const archiveFile = workspaceFilePath({ folder, generation, file: ARCHIVE_FILE });
  const snapshotFile = Option.some(cursorPath);
  const saved = baselineCache.read();
  const verified = yield* verifyBaseline({ input, saved });

  if (Option.isSome(baseline) && Option.isSome(verified)) {
    const { cursor } = verified.value;

    yield* Effect.tryPromise({
      try: () => writeFile(cursorPath, cursor),
      catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
    });
    yield* writeWorkspaceArchive({ ...input, snapshotFile });

    const metadata = yield* Effect.tryPromise({
      try: () => stat(archiveFile),
      catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
    });

    if (metadata.size <= WORKSPACE_DIFFERENTIAL_MAX_BYTES) {
      const segment = yield* splitArchive(input);

      return { baseline: baseline.value, differential: segment };
    }
  }

  yield* Effect.tryPromise({
    try: () => rm(cursorPath, { force: true }),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
  });
  yield* writeWorkspaceArchive({ ...input, snapshotFile });

  const archive = yield* splitArchive(input);

  const metadata = yield* Effect.tryPromise({
    try: () => stat(cursorPath),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
  });

  if (metadata.size <= CURSOR_MAX_BYTES) {
    const cursor = yield* Effect.tryPromise({
      try: () => readFile(cursorPath),
      catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
    });

    const cutoff = incrementalCutoff({ cursor });

    if (Option.isSome(cutoff)) {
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
    }
  }

  return archive;
});

type VerifyBaselineInput = { readonly input: IncrementalArchiveInput; readonly saved: Option.Option<ArchivedBaseline> };

const verifyBaseline = Effect.fn('verifyBaseline')(function* ({
  input,
  saved,
}: VerifyBaselineInput): Effect.fn.Return<Option.Option<ArchivedBaseline>, WorkspaceFailed> {
  const { baseline } = input;

  if (Option.isNone(baseline) || Option.isNone(saved)) {
    return Option.none();
  }

  const { identity, inventory, cutoff } = saved.value;
  const expected = baseline.value;

  if (!sameWorkspaceBaseline({ expected, observed: identity })) {
    return Option.none();
  }

  const check = Option.some({ inventory, cutoff });
  const verified = yield* scanInventory({ input, check });

  return Option.map(verified, () => saved.value);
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
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Archive, reason: String(cause) }),
  }).pipe(
    Effect.timeoutOrElse({
      duration: WORKSPACE_TRANSFER_TIMEOUT,
      orElse: () =>
        new WorkspaceFailed({
          generation,
          step: WorkspaceStep.Archive,
          reason: 'workspace inventory exceeded its deadline',
        }),
    }),
  );
});
