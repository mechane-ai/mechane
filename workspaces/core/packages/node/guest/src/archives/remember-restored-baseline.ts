import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { fullWorkspaceBaseline, GuestScope, SANDBOX_ARCHIVE_PART_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { Duration, Effect, Option } from 'effect';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceRestoreInput } from '../types.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import type { ArchiveBaselineCache } from './capture-incremental-archive.ts';
import { ARCHIVE_FILE } from './constants.ts';
import { inventoryWorkspace } from './incremental-inventory.ts';

// A tar archive with no entries consists of two zero-filled 512-byte end blocks.
const TAR_END = Buffer.alloc(BYTES_PER_KIBIBYTE);
const EMPTY_DIFFERENTIAL = gzipSync(TAR_END);
const INVENTORY_BUDGET = Duration.seconds(2);

type RestoreInput = WorkspaceRestoreInput & { readonly baselineCache: ArchiveBaselineCache };

/** Remember the extracted home before admitting commands. A later save must verify every path again. */
export const rememberRestoredBaseline = Effect.fn('rememberRestoredBaseline')(function* (
  input: RestoreInput,
): Effect.fn.Return<void> {
  const { archive, settings, generation } = input;

  if (
    settings.scope !== GuestScope.Container ||
    ('baseline' in archive && archive.differential.bytes > SANDBOX_ARCHIVE_PART_BYTES)
  ) {
    return;
  }

  const remembering = Effect.tryPromise({
    try: (signal) => rememberHome({ ...input, signal }),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
  });

  yield* remembering.pipe(
    Effect.catchTags({ WorkspaceFailed: () => Effect.void }),
    Effect.timeoutOption(INVENTORY_BUDGET),
  );
});

type RememberHomeInput = RestoreInput & { readonly signal: AbortSignal };

async function rememberHome({
  archive,
  folder,
  generation,
  settings,
  baselineCache,
  signal,
}: RememberHomeInput): Promise<void> {
  const identity = fullWorkspaceBaseline({ archive, generation });
  let differential = EMPTY_DIFFERENTIAL;

  if ('baseline' in archive) {
    const path = workspaceFilePath({ folder, generation, file: ARCHIVE_FILE });

    differential = await readFile(path, { signal });

    if (createHash('sha256').update(differential).digest('hex') !== archive.differential.sha256) {
      return;
    }
  }

  const check = Option.none();
  const inventory = await inventoryWorkspace({ home: settings.home, check, signal });

  if (Option.isSome(inventory) && !signal.aborted) {
    baselineCache.save({ identity, differential, inventory: inventory.value });
  }
}
