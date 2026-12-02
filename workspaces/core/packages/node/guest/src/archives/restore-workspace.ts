import { finishedProcess } from '@mechane/program';
import type { WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import { StartupPhase, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Option } from 'effect';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceRestoreInput } from '../types.ts';
import { prepareHomeCache } from '../workspace/prepare-home-cache.ts';
import type { ArchiveBaselineCache } from './capture-incremental-archive.ts';
import { ARCHIVE_FILE, WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { joinArchive } from './join-archive.ts';
import { rememberRestoredBaseline } from './remember-restored-baseline.ts';
import { restoreDifferential } from './restore-differential.ts';

/** Only a verified archive may replace the new machine's home, before the machine becomes ready. */
type RestoreWorkspaceInput = WorkspaceRestoreInput & {
  readonly onPhase: ObserveStartupPhase;
  readonly baselineCache: ArchiveBaselineCache;
};

export const restoreWorkspace = Effect.fn('restoreWorkspace')(function* (
  input: RestoreWorkspaceInput,
): Effect.fn.Return<void, WorkspaceFailed> {
  const { settings } = input;
  const tool = Option.none<string>();

  input.baselineCache.clear();
  input.onPhase({ phase: StartupPhase.Verify, tool });

  if ('baseline' in input.archive) {
    yield* restoreDifferential({ ...input, archive: input.archive });
  } else {
    yield* restoreFullArchive({ ...input, archive: input.archive });
  }

  yield* rememberRestoredBaseline(input);
  yield* prepareHomeCache(settings);

  input.onPhase({ phase: StartupPhase.Ready, tool });
});

type RestoreFullInput = Omit<RestoreWorkspaceInput, 'archive'> & { readonly archive: WorkspaceArchiveSegment };

const restoreFullArchive = Effect.fn('restoreFullArchive')(function* (
  input: RestoreFullInput,
): Effect.fn.Return<void, WorkspaceFailed> {
  const { generation, settings } = input;
  const tool = Option.none<string>();
  const archive = yield* joinArchive({ ...input, archive: input.archive, firstPart: 0, filename: ARCHIVE_FILE });

  input.onPhase({ phase: StartupPhase.Extract, tool });

  const files = yield* Effect.tryPromise({
    try: () => readdir(settings.home),
    catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
  });

  for (const file of files) {
    const path = join(settings.home, file);

    yield* Effect.tryPromise({
      try: () => rm(path, { recursive: true, force: true }),
      catch: (cause) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: String(cause) }),
    });
  }

  yield* finishedProcess({
    command: 'tar',
    args: ['-xzf', archive, '-C', settings.home],
    environment: { PATH: settings.path },
    timeout: WORKSPACE_TRANSFER_TIMEOUT,
  }).pipe(
    Effect.mapError(
      (failure) => new WorkspaceFailed({ generation, step: WorkspaceStep.Restore, reason: failure.reason }),
    ),
  );
});
