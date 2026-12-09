import { blake3 } from '@noble/hashes/blake3.js';
import { Effect, Option, Record } from 'effect';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { GenerateStep, WORKSPACE_FOLDER } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { readLock } from './read-lock.ts';

/** The lock records upstream contract origins and exact bytes for their installed tool configuration. */
export const checkInstalledAssets = Effect.fn('checkInstalledAssets')(function* (): Effect.fn.Return<
  void,
  GenerateFailed
> {
  const lock = yield* readLock();

  for (const [contract, { files }] of Record.toEntries(lock.contracts)) {
    const path = resolve(WORKSPACE_FOLDER, '../..', contract);
    const metadata = yield* Effect.tryPromise({
      try: () => lstat(path),
      catch: (cause) => new GenerateFailed({ step: GenerateStep.Read, path: contract, reason: String(cause) }),
    });

    if (!metadata.isFile()) {
      return yield* new GenerateFailed({
        step: GenerateStep.Read,
        path: contract,
        reason: 'Installed contract must be a regular file',
      });
    }

    for (const [asset, expected] of Record.toEntries(Option.getOrElse(files, () => ({})))) {
      const file = resolve(dirname(path), asset);
      const bytes = yield* Effect.tryPromise({
        try: () => readFile(file),
        catch: (cause) => new GenerateFailed({ step: GenerateStep.Read, path: file, reason: String(cause) }),
      });
      const actual = 'blake3:' + Buffer.from(blake3(bytes)).toString('hex');

      if (actual !== expected) {
        return yield* new GenerateFailed({
          step: GenerateStep.Read,
          path: file,
          reason: 'Asset digest differs from .tenet.lock',
        });
      }
    }
  }
});
