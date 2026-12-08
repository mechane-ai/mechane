import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { createFile, PrivateMode } from '@mechane/program';
import type { ManagedSessionId, WorkspaceId } from '@mechane/records';
import { Effect, Option, Redacted } from 'effect';
import { lstatSync } from 'node:fs';
import { access, constants, realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

type WakeTargetPath = { readonly targetFile: string };

type WakeTargetFile = WakeTargetPath & {
  readonly workspaceId: WorkspaceId;
  readonly sessionId: ManagedSessionId;
  readonly credential: Redacted.Redacted;
};

export const checkWakeTargetPath = Effect.fn('checkWakeTargetPath')(function* ({
  targetFile,
}: WakeTargetPath): Effect.fn.Return<string, CredentialsFailed> {
  const path = resolve(targetFile);
  const folder = dirname(path);

  const pathFailure = {
    step: CredentialsStep.Write,
    path: targetFile,
    reason: 'Choose a new file in an existing writable directory',
  };

  const realFolder = yield* Effect.tryPromise({
    try: () => realpath(folder),
    catch: () => new CredentialsFailed(pathFailure),
  });

  yield* Effect.tryPromise({
    try: () => access(folder, constants.W_OK),
    catch: () => new CredentialsFailed(pathFailure),
  });

  const existing = yield* Effect.try({
    try: () => lstatSync(path, { throwIfNoEntry: false }),
    catch: () => new CredentialsFailed(pathFailure),
  });

  const target = Option.fromNullishOr(existing);

  if (realFolder !== folder || Option.isSome(target)) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Write,
      path: targetFile,
      reason: 'Choose a new file with no symbolic links in its path',
    });
  }

  return path;
});

export const writeWakeTargetFile = Effect.fn('writeWakeTargetFile')(function* ({
  targetFile,
  workspaceId,
  sessionId,
  credential,
}: WakeTargetFile): Effect.fn.Return<void, CredentialsFailed> {
  const destination = yield* checkWakeTargetPath({ targetFile });

  const token = Redacted.value(credential);
  const contents = JSON.stringify({ workspaceId, sessionId, credential: token });

  yield* createFile({ path: destination, contents: `${contents}\n`, mode: PrivateMode.File }).pipe(
    Effect.mapError(
      ({ step, path }) =>
        new CredentialsFailed({ step, path, reason: 'Could not create a new private wake target file' }),
    ),
  );
});
