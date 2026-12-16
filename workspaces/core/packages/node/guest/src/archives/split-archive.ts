import type { WorkspaceArchiveSegment } from '@mechane/sandbox-wire';
import { SANDBOX_ARCHIVE_PART_BYTES, WorkspaceStep } from '@mechane/sandbox-wire';
import { createHash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { archivePartName } from '../archive-files/archive-part-name.ts';
import type { WorkspaceFilesInput } from '../types.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { requireStagingSpace } from './staging-space.ts';

type SplitArchiveInput = Pick<WorkspaceFilesInput, 'folder' | 'generation'> & {
  readonly chunks: AsyncIterable<Uint8Array> | ReadonlyArray<Uint8Array>;
  readonly signal: AbortSignal;
};

/** Writers stay frozen until tar exits and every part is on disk. No second copy of the gzip file is needed. */
export async function splitArchive({
  folder,
  generation,
  chunks,
  signal,
}: SplitArchiveInput): Promise<WorkspaceArchiveSegment> {
  const buffer = Buffer.alloc(SANDBOX_ARCHIVE_PART_BYTES);
  const hash = createHash('sha256');
  const state = { bytes: 0, parts: 0, buffered: 0 };
  const directory = workspaceFilePath({ folder, generation, file: '' });

  const flush: () => Promise<void> = async () => {
    const file = archivePartName({ part: state.parts });
    const path = workspaceFilePath({ folder, generation, file });
    const body = buffer.subarray(0, state.buffered);

    await requireStagingSpace({ generation, step: WorkspaceStep.Archive, directory, bytes: body.length });
    await writeFile(path, body, { flag: 'wx', signal });
    hash.update(body);

    state.bytes += body.length;
    state.parts += 1;
    state.buffered = 0;
  };

  const append: (chunk: Uint8Array) => Promise<void> = async (chunk) => {
    for (let offset = 0; offset < chunk.length;) {
      const end = Math.min(offset + buffer.length - state.buffered, chunk.length);
      const slice = chunk.subarray(offset, end);

      buffer.set(slice, state.buffered);
      state.buffered += slice.length;
      offset = end;

      if (state.buffered === buffer.length) {
        await flush();
      }
    }
  };

  for await (const chunk of chunks) {
    await append(chunk);
  }

  if (state.buffered > 0) {
    await flush();
  }

  return { bytes: state.bytes, parts: state.parts, sha256: hash.digest('hex') };
}
