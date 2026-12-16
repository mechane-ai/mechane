import { finishedProcess } from '@mechane/program';
import { Bytes, BYTES_PER_KIBIBYTE } from '@mechane/records';
import { CheckpointFailureClass, StartupPhase, WORKSPACE_MAX_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Option, Result } from 'effect';
import type { Scope } from 'effect';
import { createReadStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip } from 'node:zlib';
import type { ReadRestorePart } from '../archive-files/validated-workspace-part.ts';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceRestoreInput } from '../types.ts';
import { archiveFileFailure } from './archive-file-failure.ts';
import { boundedArchive } from './bounded-archive.ts';
import { ARCHIVE_FILE, TAR_BLOCK_BYTES, TAR_END_BYTES, WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { joinArchive } from './join-archive.ts';
import { requireStagingSpace } from './staging-space.ts';

type ExtractWorkspaceInput = Omit<WorkspaceRestoreInput, 'settings'> & {
  readonly home: string;
  readonly path: string;
  readonly readPart: ReadRestorePart;
  readonly onPhase?: ObserveStartupPhase;
};

type RestoreSegments = Pick<ExtractWorkspaceInput, 'archive' | 'folder' | 'generation' | 'readPart'>;
const EXPANSION_CHUNK_BYTES = 256 * BYTES_PER_KIBIBYTE;

type Expansion = Pick<ExtractWorkspaceInput, 'generation'> & {
  readonly directory: string;
  readonly segment: string;
  readonly signal: AbortSignal;
};

/** A gzip trailer stores the expanded size modulo 2^32. Count the actual stream before tar can fill the disk. */
async function checkExpansion({ generation, directory, segment, signal }: Expansion): Promise<void> {
  const maximumBytes = Bytes.make(WORKSPACE_MAX_BYTES);
  const input = createReadStream(segment, { signal });
  const gzip = createGunzip({ chunkSize: EXPANSION_CHUNK_BYTES });
  const bounded = boundedArchive({ generation, maximumBytes, failureClass: CheckpointFailureClass.TarLimit });
  const size = { bytes: 0, ending: Buffer.alloc(0) };

  const count: (chunks: AsyncIterable<Uint8Array>) => Promise<void> = async (chunks) => {
    for await (const chunk of chunks) {
      const tail = chunk.subarray(-TAR_END_BYTES);

      size.ending = Buffer.concat([size.ending, tail]).subarray(-TAR_END_BYTES);
      size.bytes += chunk.byteLength;
    }
  };

  await pipeline(input, gzip, bounded, count, { signal });

  // GNU tar can exit successfully on a truncated header and replace a populated home with an empty directory.
  const step = WorkspaceStep.Restore;
  const marker = Buffer.alloc(TAR_END_BYTES);

  if (size.bytes % TAR_BLOCK_BYTES !== 0 || !size.ending.equals(marker)) {
    const failure = new WorkspaceFailed({ generation, step, reason: 'incomplete workspace tar stream' });

    Result.getOrThrow(Result.fail(failure));
  }

  await requireStagingSpace({ generation, directory, bytes: size.bytes, step });
}

const prepareSegments = Effect.fn('prepareSegments')(function* (
  input: RestoreSegments,
): Effect.fn.Return<ReadonlyArray<string>, WorkspaceFailed> {
  const { archive } = input;

  if (!('baseline' in archive)) {
    const full = yield* joinArchive({ ...input, archive, firstPart: 0, filename: ARCHIVE_FILE });

    return [full];
  }

  const base = yield* joinArchive({ ...input, archive: archive.baseline, firstPart: 0, filename: 'baseline.tar.gz' });

  const differential = yield* joinArchive({
    ...input,
    archive: archive.differential,
    firstPart: archive.baseline.parts,
    filename: ARCHIVE_FILE,
  });

  return [base, differential];
});

type StagingInput = Pick<ExtractWorkspaceInput, 'home' | 'generation'>;

const openStaging = Effect.fn('openStaging')(function* ({
  home,
  generation,
}: StagingInput): Effect.fn.Return<string, WorkspaceFailed, Scope.Scope> {
  const prefix = join(home, '.restore-');
  const step = WorkspaceStep.Restore;

  const opening = Effect.tryPromise({
    try: () => mkdtemp(prefix),
    catch: () => new WorkspaceFailed({ generation, step, reason: 'cannot create workspace staging directory' }),
  });

  const release: (directory: string) => Effect.Effect<void> = (directory) => {
    const removing = Effect.tryPromise({
      try: () => rm(directory, { force: true, recursive: true }),
      catch: () => new WorkspaceFailed({ generation, step, reason: 'cannot remove workspace staging directory' }),
    });

    return removing.pipe(Effect.orDie);
  };

  return yield* Effect.acquireRelease(opening, release);
});

/** Verify every segment before extracting into a fresh private directory. Only startup can install this tree. */
export const extractWorkspace = Effect.fn('extractWorkspace')(function* (
  input: ExtractWorkspaceInput,
): Effect.fn.Return<string, WorkspaceFailed, Scope.Scope> {
  const { generation, path, archive, onPhase } = input;
  const step = WorkspaceStep.Restore;
  const segments = yield* prepareSegments(input);
  const tool = Option.none<string>();

  if (onPhase !== undefined) {
    onPhase({ phase: StartupPhase.Extract, tool });
  }

  const staging = yield* openStaging(input);

  for (const segment of segments) {
    yield* Effect.tryPromise({
      try: (signal) => checkExpansion({ generation, directory: staging, segment, signal }),
      catch: (cause) => new WorkspaceFailed({ ...archiveFileFailure({ generation, cause }), step }),
    }).pipe(
      Effect.timeoutOrElse({
        duration: WORKSPACE_TRANSFER_TIMEOUT,
        orElse: () => new WorkspaceFailed({ generation, step, reason: 'workspace expansion exceeded its deadline' }),
      }),
    );

    const args = ['-xpzf', segment, '-C', staging];

    if ('baseline' in archive) {
      args.unshift('--incremental');
    }

    yield* finishedProcess({
      command: 'tar',
      args,
      environment: { PATH: path },
      timeout: WORKSPACE_TRANSFER_TIMEOUT,
    }).pipe(Effect.mapError(() => new WorkspaceFailed({ generation, step, reason: 'workspace extraction failed' })));
  }

  return staging;
});
