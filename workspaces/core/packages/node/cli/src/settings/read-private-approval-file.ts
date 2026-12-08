import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { PrivateMode } from '@mechane/program';
import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { Effect, Option } from 'effect';
import type { Scope } from 'effect';
import { constants, open } from 'node:fs/promises';

const PRIVATE_FILE_MAX_BYTES = 8 * BYTES_PER_KIBIBYTE;
const FILE_MODE_RANGE = 0o1000;
const OPEN_PRIVATE_FLAGS = constants.O_RDONLY + constants.O_NOFOLLOW + constants.O_NONBLOCK;

type PrivateFile = { readonly path: string; readonly reason: string };

export const readPrivateApprovalFile = Effect.fn('readPrivateApprovalFile')(function* ({
  path,
  reason,
}: PrivateFile): Effect.fn.Return<string, CredentialsFailed, Scope.Scope> {
  const reading = { step: CredentialsStep.Read, path, reason };

  const opened = Effect.tryPromise({
    try: () => open(path, OPEN_PRIVATE_FLAGS),
    catch: () => new CredentialsFailed(reading),
  });

  const file = yield* Effect.acquireRelease(opened, (handle) =>
    Effect.tryPromise({ try: () => handle.close(), catch: () => new CredentialsFailed(reading) }).pipe(Effect.orDie),
  );

  const fileStatus = yield* Effect.tryPromise({ try: () => file.stat(), catch: () => new CredentialsFailed(reading) });

  const getOwnerId = Option.fromNullishOr(process.getuid);
  const isOwned = Option.isNone(getOwnerId) || fileStatus.uid === getOwnerId.value();
  const hasPrivateMode = fileStatus.mode % FILE_MODE_RANGE === PrivateMode.File;
  const hasSafeSize = fileStatus.size <= PRIVATE_FILE_MAX_BYTES;
  const hasPrivateOwner = isOwned && hasPrivateMode;

  if (!fileStatus.isFile() || !hasPrivateOwner || !hasSafeSize) {
    return yield* new CredentialsFailed(reading);
  }

  return yield* Effect.tryPromise({ try: () => file.readFile('utf8'), catch: () => new CredentialsFailed(reading) });
}, Effect.scoped);
