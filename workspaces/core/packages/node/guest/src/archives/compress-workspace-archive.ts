import { Bytes, BYTES_PER_KIBIBYTE } from '@mechane/records';
import type { WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import {
  CheckpointFailureClass,
  WORKSPACE_ARCHIVE_MAX_BYTES,
  WORKSPACE_MAX_BYTES,
  WorkspaceStep,
} from '@mechane/sandbox-wire';
import { Effect, Schema } from 'effect';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { WorkspaceFailed } from '../errors.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { archiveFileFailure } from './archive-file-failure.ts';
import { boundedArchive } from './bounded-archive.ts';
import { WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { splitArchive } from './split-archive.ts';
import type { ArchiveCapture, ArchiveProcess } from './types.ts';

const GZIP_CHUNK_BYTES = 256 * BYTES_PER_KIBIBYTE;
const GZIP_MEMORY_LEVEL = 9;

type CompressWorkspaceArchiveInput = WorkspaceFilesInput & Pick<ArchiveProcess, 'child'>;

export const compressWorkspaceArchive = Effect.fn('compressWorkspaceArchive')(function* ({
  generation,
  folder,
  child,
}: CompressWorkspaceArchiveInput): Effect.fn.Return<ArchiveCapture<WorkspaceArchiveSegment>, WorkspaceFailed> {
  const rawBytes = Bytes.make(WORKSPACE_MAX_BYTES);
  const compressedBytes = Bytes.make(WORKSPACE_ARCHIVE_MAX_BYTES);
  const raw = boundedArchive({ generation, maximumBytes: rawBytes, failureClass: CheckpointFailureClass.TarLimit });

  const compressed = boundedArchive({
    generation,
    maximumBytes: compressedBytes,
    failureClass: CheckpointFailureClass.GzipLimit,
  });

  const gzip = createGzip({ chunkSize: GZIP_CHUNK_BYTES, memLevel: GZIP_MEMORY_LEVEL });

  const write: (signal: AbortSignal) => Promise<WorkspaceArchiveSegment> = (signal) => {
    const sink: (chunks: AsyncIterable<Uint8Array>) => Promise<WorkspaceArchiveSegment> = (chunks) =>
      splitArchive({ folder, generation, chunks, signal });

    return pipeline(child.stdout, raw, gzip, compressed, sink, { signal });
  };

  const archive = yield* Effect.tryPromise({
    try: (signal) => write(signal),
    catch: (cause) => new WorkspaceFailed(archiveFileFailure({ generation, cause })),
  }).pipe(
    Effect.timeoutOrElse({
      duration: WORKSPACE_TRANSFER_TIMEOUT,
      orElse: () =>
        new WorkspaceFailed({
          generation,
          step: WorkspaceStep.Archive,
          reason: 'workspace archive exceeded its deadline',
          evidence: { failureClass: CheckpointFailureClass.Timeout },
        }),
    }),
  );

  // After the pipeline finishes, zlib's input count includes the complete tar stream and its padding.
  const tarBytes = gzip.bytesWritten;

  if (Schema.is(Bytes)(tarBytes) && tarBytes <= rawBytes) {
    return { archive, tarBytes };
  }

  return { archive };
});
