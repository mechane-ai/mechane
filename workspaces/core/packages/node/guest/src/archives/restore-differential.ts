import { finishedProcess } from '@mechane/program';
import type { WorkspaceDifferentialArchive } from '@mechane/sandbox-wire';
import { StartupPhase, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import type { Scope } from 'effect';
import { chmod, mkdtemp, readdir, rename, rm, stat, utimes } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { ARCHIVE_FILE, WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { joinArchive } from './join-archive.ts';

type RestoreDifferentialInput = WorkspaceFilesInput & {
  readonly archive: WorkspaceDifferentialArchive;
  readonly onPhase: ObserveStartupPhase;
};

/** Verify both streams before applying the differential to a fresh copy of its exact baseline. */
export const restoreDifferential = Effect.fn('restoreDifferential')(function* (
  input: RestoreDifferentialInput,
): Effect.fn.Return<void, WorkspaceFailed, Scope.Scope> {
  const { archive, generation, settings } = input;
  const { home } = settings;
  const base = yield* joinArchive({ ...input, archive: archive.baseline, firstPart: 0, filename: 'baseline.tar.gz' });

  const differential = yield* joinArchive({
    ...input,
    archive: archive.differential,
    firstPart: archive.baseline.parts,
    filename: ARCHIVE_FILE,
  });

  const tool = Option.none<string>();

  input.onPhase({ phase: StartupPhase.Extract, tool });

  const prefix = join(home, '.restore-');

  const opening = Effect.tryPromise({
    try: () => mkdtemp(prefix),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
  });

  const release: (path: string) => Effect.Effect<void> = (path) => {
    const removing = Effect.tryPromise({
      try: () => rm(path, { force: true, recursive: true }),
      catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
    });

    return removing.pipe(Effect.ignoreCause);
  };

  const staging = yield* Effect.acquireRelease(opening, release);

  for (const path of [base, differential]) {
    yield* finishedProcess({
      command: 'tar',
      args: ['--incremental', '-xzf', path, '-C', staging],
      environment: { PATH: settings.path },
      timeout: WORKSPACE_TRANSFER_TIMEOUT,
    }).pipe(Effect.mapError(({ reason }) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason })));
  }

  yield* Effect.tryPromise({
    try: () => installHome({ home, staging }),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
  });
}, Effect.scoped);

type InstallHomeInput = { readonly home: string; readonly staging: string };

async function installHome({ home, staging }: InstallHomeInput): Promise<void> {
  const metadata = await stat(staging);
  const stagingName = basename(staging);
  const previous = await readdir(home);

  for (const entry of previous) {
    if (entry !== stagingName) {
      const path = join(home, entry);

      await rm(path, { force: true, recursive: true });
    }
  }

  const restored = await readdir(staging);

  for (const entry of restored) {
    const source = join(staging, entry);
    const destination = join(home, entry);

    await rename(source, destination);
  }

  await rm(staging, { recursive: true });
  await chmod(home, metadata.mode);
  await utimes(home, metadata.atime, metadata.mtime);
}
