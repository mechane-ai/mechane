import type { ContractLock } from '@mechane/rule-shapes';
import type { ContractText } from '@mechane/rules';
import { blake3 } from '@noble/hashes/blake3.js';
import { Effect, Option, Record, Schema } from 'effect';
import { lstat, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { GenerateStep, WORKSPACE_FOLDER } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { decodeYaml } from '../files/read-yaml.ts';
import { readLock } from './read-lock.ts';

type CheckInstalledAssetsInput = { readonly contracts: ReadonlyArray<ContractText> };

type Installation = ContractLock['contracts'][string];

type CheckFilesInput = Pick<Installation, 'files'> & { readonly contract: string };

type CheckSuccessorInput = CheckInstalledAssetsInput & {
  readonly path: string;
  readonly source: string;
  readonly successor: Option.Option.Value<Installation['successor']>;
};

/** The lock records upstream contract origins and exact bytes for their installed tool configuration. */
export const checkInstalledAssets = Effect.fn('checkInstalledAssets')(function* ({
  contracts,
}: CheckInstalledAssetsInput): Effect.fn.Return<void, GenerateFailed> {
  const lock = yield* readLock();

  for (const [contract, { contract: source, files, successor }] of Record.toEntries(lock.contracts)) {
    if (Option.isSome(successor)) {
      if (Option.isSome(files)) {
        return yield* new GenerateFailed({
          step: GenerateStep.Read,
          path: contract,
          reason: 'Keep installed assets with their original contract',
        });
      }

      yield* checkSuccessor({ contracts, path: contract, source, successor: successor.value });
    } else {
      yield* checkFiles({ contract, files });
    }
  }
});

const checkFiles = Effect.fn('checkFiles')(function* ({
  contract,
  files,
}: CheckFilesInput): Effect.fn.Return<void, GenerateFailed> {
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
});

/** A historical source keeps its anchor in the active document that declares the replacement. */
const checkSuccessor = Effect.fn('checkSuccessor')(function* ({
  contracts,
  path,
  source,
  successor,
}: CheckSuccessorInput): Effect.fn.Return<void, GenerateFailed> {
  const target = contracts.find(({ name }) => name === successor.contract);

  if (target === undefined || contracts.some(({ name }) => name === source)) {
    return yield* new GenerateFailed({
      step: GenerateStep.Read,
      path,
      reason: 'An absorbed contract must resolve directly to an active successor',
    });
  }

  const { anchor } = successor;
  const prior = `${source}#${anchor}`;
  const schema = Schema.Struct({ replaces: Schema.Struct({ [anchor]: Schema.Tuple([Schema.Literal(prior)]) }) });

  yield* decodeYaml({ path: target.path, text: target.layout.header, schema });
});
