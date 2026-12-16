import { contractLayout } from '@mechane/rule-shapes';
import type { ContractText } from '@mechane/rules';
import { Effect, Option, Schema } from 'effect';
import { globSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { GenerateStep, WORKSPACE_FOLDER } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { readInput } from './read-input.ts';
import { decodeYaml } from './read-yaml.ts';

/** A contract's folder name: its number, then its name, such as `027-code-boolean-names`. */
const CONTRACT_FOLDER = /^\d{3}-[a-z0-9-]+$/;

/** The file of a contract in its folder. */
const CONTRACT_FILE = 'CONTRACT.md';

/** The number that starts a contract's folder name, before the contract's name. */
const CONTRACT_NUMBER = /^\d{3}-/;

type ContractPlacesInput = { readonly folder: string };

/** A contract's name, its folder's without the number, and the path of its file relative to the workspace. */
type ContractPlace = { readonly name: string; readonly path: string };

/** Keep product, package and factory contracts in stable order for the generated names. */
export const readContracts = Effect.fn('readContracts')(function* (): Effect.fn.Return<
  ReadonlyArray<ContractText>,
  GenerateFailed
> {
  const local = yield* Effect.try({
    try: () => globSync('packages/*/*/.contracts', { cwd: WORKSPACE_FOLDER }),
    catch: (cause) => new GenerateFailed({ step: GenerateStep.Read, path: WORKSPACE_FOLDER, reason: String(cause) }),
  });
  const folders = ['.contracts', ...local.toSorted(), '../../.contracts'];
  const listings = yield* Effect.forEach(folders, (folder) => contractPlaces({ folder }), { concurrency: 1 });

  return yield* Effect.forEach(listings.flat(), readContract, { concurrency: 1 });
});

/** Tenet status also accepts legacy documents. Every registry entry needs a native clause and a matching id. */
const readContract = Effect.fn('readContract')(function* ({
  name,
  path,
}: ContractPlace): Effect.fn.Return<ContractText, GenerateFailed> {
  const text = yield* readInput({ path });
  const layout = contractLayout({ text });

  if (Option.isNone(layout)) {
    return yield* new GenerateFailed({
      step: GenerateStep.Read,
      path,
      reason:
        'Add YAML frontmatter and an anchored Tenet clause outside fenced code, such as `## Requests expire. {#expiry}`',
    });
  }

  const schema = Schema.Struct({ id: Schema.Literal(name) });

  yield* decodeYaml({ path, text: layout.value.header, schema });

  return { name, path, text, layout: layout.value };
});

/** The contracts of one folder, sorted: each one's name, its folder's without the number, and its file's path. */
const contractPlaces = Effect.fn('contractPlaces')(function* ({
  folder,
}: ContractPlacesInput): Effect.fn.Return<ReadonlyArray<ContractPlace>, GenerateFailed> {
  const absolute = join(WORKSPACE_FOLDER, folder);

  const entries = yield* Effect.tryPromise({
    try: () => readdir(absolute),
    catch: (cause) => new GenerateFailed({ step: GenerateStep.Read, path: folder, reason: String(cause) }),
  });

  const contractPlace: (entry: string) => ContractPlace = (entry) => ({
    name: entry.replace(CONTRACT_NUMBER, ''),
    path: join(folder, entry, CONTRACT_FILE),
  });

  return entries
    .filter((entry) => CONTRACT_FOLDER.test(entry))
    .toSorted()
    .map(contractPlace);
});
