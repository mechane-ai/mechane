import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { Effect, Option } from 'effect';
import { lstatSync } from 'node:fs';
import { access, constants, realpath } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';

type PrivateFilePath = { readonly targetFile: string };

export const checkUnusedPrivateFilePath = Effect.fn('checkUnusedPrivateFilePath')(function* ({
  targetFile,
}: PrivateFilePath): Effect.fn.Return<string, CredentialsFailed> {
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
