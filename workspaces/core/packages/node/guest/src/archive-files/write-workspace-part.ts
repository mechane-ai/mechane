import { HttpStatusCode } from '@mechane/records';
import { CheckpointFailureClass } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Effect, Result, Schema } from 'effect';
import { link, lstat, mkdir, rm, writeFile } from 'node:fs/promises';
import { archiveFileFailure } from '../archives/archive-file-failure.ts';
import { requireStagingSpace } from '../archives/staging-space.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { ServedAnswer, WorkspaceRequest } from '../types.ts';
import { readWorkspaceBody } from '../workspace/read-workspace-body.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { archivePartName } from './archive-part-name.ts';
import { readBoundedWorkspaceFile } from './read-workspace-part.ts';

type WriteWorkspacePartInput = WorkspaceRequest & { readonly folder: string };

export const writeWorkspacePart = Effect.fn('writeWorkspacePart')(function* (
  input: WriteWorkspacePartInput,
): Effect.fn.Return<ServedAnswer, WorkspaceFailed> {
  const { folder, generation, part, step } = input;
  const name = archivePartName({ part });
  const path = workspaceFilePath({ folder, generation, file: name });
  const body = yield* readWorkspaceBody(input);
  const accepted = { status: HttpStatusCode.Ok, headers: {}, body: '' } as const;

  // A disconnected request keeps its part reservation through the last filesystem operation.
  const published = yield* Effect.tryPromise({
    try: () => publishPart({ folder, generation, step, name, path, body }),
    catch: (cause) => new WorkspaceFailed({ ...archiveFileFailure({ generation, cause }), step }),
  }).pipe(Effect.uninterruptible);

  if (!published) {
    const stored = yield* readBoundedWorkspaceFile({ path, generation }).pipe(Effect.uninterruptible);

    if (!body.equals(stored)) {
      const evidence = { failureClass: CheckpointFailureClass.GenerationConflict } as const;

      return yield* new WorkspaceFailed({ generation, step, reason: 'workspace part changed', evidence });
    }
  }

  return accepted;
});

type PublishPartInput = Pick<WriteWorkspacePartInput, 'folder' | 'generation' | 'step'> & {
  readonly name: string;
  readonly path: string;
  readonly body: Buffer;
};

const MISSING_FILE_CODE = 'ENOENT';
const MissingPart = Schema.Struct({ code: Schema.Literal(MISSING_FILE_CODE) });

async function publishPart({ folder, generation, step, name, path, body }: PublishPartInput): Promise<boolean> {
  const promise = lstat(path);
  const existing = await capturePromise({ promise });

  if (Result.isSuccess(existing)) {
    return false;
  }

  if (!Schema.is(MissingPart)(existing.failure)) {
    Result.getOrThrow(existing);
  }

  const directory = workspaceFilePath({ folder, generation, file: '' });
  const pending = workspaceFilePath({ folder, generation, file: `${name}.pending` });

  await mkdir(directory, { recursive: true });
  await requireStagingSpace({ generation, step, directory, bytes: body.byteLength });

  try {
    await writeFile(pending, body, { flag: 'wx' });
    await link(pending, path);
  } finally {
    await rm(pending, { force: true });
  }

  return true;
}
