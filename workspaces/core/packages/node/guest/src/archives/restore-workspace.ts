import { StartupPhase, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import type { Scope } from 'effect';
import { chmod, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { basename, sep } from 'node:path';
import { readWorkspacePart } from '../archive-files/read-workspace-part.ts';
import type { ReadRestorePart } from '../archive-files/validated-workspace-part.ts';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceRestoreInput } from '../types.ts';
import { prepareHomeCache } from '../workspace/prepare-home-cache.ts';
import type { ArchiveBaselineCache } from './capture-incremental-archive.ts';
import { extractWorkspace } from './extract-workspace.ts';
import { rememberRestoredBaseline } from './remember-restored-baseline.ts';

type RestoreWorkspaceInput = WorkspaceRestoreInput & {
  readonly onPhase: ObserveStartupPhase;
  readonly baselineCache: ArchiveBaselineCache;
};

export const restoreWorkspace = Effect.fn('restoreWorkspace')(function* (
  input: RestoreWorkspaceInput,
): Effect.fn.Return<void, WorkspaceFailed, Scope.Scope> {
  const { settings, generation, folder } = input;
  const { home, path } = settings;
  const tool = Option.none<string>();
  const readPart: ReadRestorePart = (part) => readWorkspacePart({ generation, folder, part });

  input.baselineCache.clear();
  input.onPhase({ phase: StartupPhase.Verify, tool });

  const staging = yield* extractWorkspace({ ...input, home, path, readPart });

  yield* Effect.tryPromise({
    try: () => installHome({ home, staging }),
    catch: () =>
      new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: 'workspace installation failed' }),
  });

  yield* rememberRestoredBaseline(input);
  yield* prepareHomeCache(settings);

  input.onPhase({ phase: StartupPhase.Ready, tool });
}, Effect.scoped);

type InstallHomeInput = { readonly home: string; readonly staging: string };
type EntryInput = { readonly directory: string; readonly entry: Buffer };

/** Top-level filenames can contain bytes that UTF-8 decoding would replace. */
function workspaceEntryPath({ directory, entry }: EntryInput): Buffer {
  const prefix = Buffer.from(directory);
  const separator = Buffer.from(sep);

  return Buffer.concat([prefix, separator, entry]);
}

async function installHome({ home, staging }: InstallHomeInput): Promise<void> {
  const metadata = await stat(staging);
  const stagingName = basename(staging);
  const reserved = Buffer.from(stagingName);
  const previous = await readdir(home, { encoding: 'buffer' });
  const restored = await readdir(staging, { encoding: 'buffer' });

  for (const entry of previous) {
    if (!entry.equals(reserved)) {
      const path = workspaceEntryPath({ directory: home, entry });

      await rm(path, { force: true, recursive: true });
    }
  }

  for (const entry of restored) {
    const source = workspaceEntryPath({ directory: staging, entry });
    const destination = workspaceEntryPath({ directory: home, entry });

    await rename(source, destination);
  }

  await rm(staging, { recursive: true });
  await chmod(home, metadata.mode);
  await utimes(home, metadata.atime, metadata.mtime);
}
