import type { WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import { Deferred, Effect } from 'effect';
import type { Scope } from 'effect';
import type { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { compressWorkspaceArchive } from './compress-workspace-archive.ts';
import { spawnArchive } from './spawn-archive.ts';
import { stopArchive } from './stop-archive.ts';
import type { ArchiveWriteOptions } from './types.ts';

/** Both the plain tar stream and its compressed representation have fixed limits before they reach disk. */
export const writeWorkspaceArchive = Effect.fn('writeWorkspaceArchive')(function* (
  input: WorkspaceFilesInput & ArchiveWriteOptions,
): Effect.fn.Return<WorkspaceArchiveSegment, WorkspaceFailed, Scope.Scope> {
  const starting = spawnArchive(input);
  const { child, exited } = yield* Effect.acquireRelease(starting, stopArchive);

  const archive = yield* compressWorkspaceArchive({ ...input, child });

  yield* Deferred.await(exited);

  return archive;
}, Effect.scoped);
