import { FileRole } from '@mechane/rule-shapes';
import { CONTRACTS, FILE_ROLES } from '@mechane/rules';
import type { ContractText } from '@mechane/rules';
import { Effect, Option, Record, Schema } from 'effect';
import { globSync } from 'node:fs';
import { basename, matchesGlob } from 'node:path';
import { GenerateStep, WORKSPACE_FOLDER } from '../constants.ts';
import { GenerateFailed } from '../errors.ts';
import { isScanned } from '../explain/is-scanned.ts';
import { readInput } from '../files/read-input.ts';
import { decodeYaml } from '../files/read-yaml.ts';
import type { RuleFile } from '../types.ts';

const Scope = Schema.Struct({ governs: Schema.Array(Schema.String) });
const Manifest = Schema.Struct({
  bin: Schema.OptionFromOptionalKey(Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)])),
  scripts: Schema.OptionFromOptionalKey(Schema.Record(Schema.String, Schema.String)),
});

const TYPESCRIPT_COMMAND =
  /\b(?:node|bun|tsx|deno)\s+(?!--test\b)(?:(?:run|build|--?[\w=-]+)\s+)*["']?([^\s"']+?\.ts)\b/g;
const FACTORY_COMMAND_FILES = [
  '../../mise.toml',
  '../../.config/**/*.sh',
  '../../.config/public/tasks.toml',
  '../../.github/**/*.{yaml,yml,sh}',
] as const;
const outputRoles: ReadonlyArray<string> = [...FILE_ROLES[FileRole.Output], ...FILE_ROLES[FileRole.ProcessShutdown]];

type ProgramScopesInput = {
  readonly contracts: ReadonlyArray<ContractText>;
  readonly files: ReadonlyArray<string>;
  readonly ruleFiles: ReadonlyArray<RuleFile>;
};

type ScopeInput = Pick<ProgramScopesInput, 'contracts'> & { readonly name: string };

const scopeOf = Effect.fn('scopeOf')(function* ({
  contracts,
  name,
}: ScopeInput): Effect.fn.Return<(path: string) => boolean, GenerateFailed> {
  const contract = contracts.find((entry) => entry.name === name);

  if (contract === undefined) {
    return yield* new GenerateFailed({ step: GenerateStep.Read, path: name, reason: 'Missing program contract' });
  }

  const { governs } = yield* decodeYaml({ path: contract.path, text: contract.layout.header, schema: Scope });
  const files = governs.filter((glob) => !glob.startsWith('!'));
  const ignores = Option.some(governs.filter((glob) => glob.startsWith('!')).map((glob) => glob.slice(1)));

  return (path: string): boolean => isScanned({ path, files, ignores });
});

function commandPaths(command: string): ReadonlyArray<string> {
  return [...command.matchAll(TYPESCRIPT_COMMAND)].flatMap((match) => match.slice(1));
}

const declaredEntries = Effect.fn('declaredEntries')(function* (
  path: string,
): Effect.fn.Return<ReadonlyArray<string>, GenerateFailed> {
  const text = yield* readInput({ path });

  if (basename(path) !== 'package.json') {
    return commandPaths(text);
  }

  const { bin, scripts } = yield* decodeYaml({ path, text, schema: Manifest });
  const commands = Option.toArray(scripts).flatMap(Record.values).flatMap(commandPaths);
  const binaries = Option.toArray(bin).flatMap((value) => {
    if (typeof value === 'string') {
      return [value];
    }

    return Record.values(value);
  });

  return [...commands, ...binaries.filter((file) => file.endsWith('.ts'))];
});

type DeclaredEntriesInput = Pick<ProgramScopesInput, 'files'> & { readonly isEntry: (path: string) => boolean };

const checkDeclaredEntries = Effect.fn('checkDeclaredEntries')(function* ({
  files,
  isEntry,
}: DeclaredEntriesInput): Effect.fn.Return<void, GenerateFailed> {
  const declarations = files.filter((file) => /(?:^|\/)(?:mise\.toml|package\.json|[^/]+\.sh)$/.test(file));
  const factory = yield* Effect.try({
    try: () => globSync(FACTORY_COMMAND_FILES, { cwd: WORKSPACE_FOLDER }),
    catch: (cause) => new GenerateFailed({ step: GenerateStep.Read, path: WORKSPACE_FOLDER, reason: String(cause) }),
  });

  for (const path of [...factory, ...declarations]) {
    const entries = yield* declaredEntries(path);

    for (const entry of entries) {
      if (!isEntry(entry.replace(/^(?:\.{1,2}\/)+/, ''))) {
        return yield* new GenerateFailed({
          step: GenerateStep.Read,
          path,
          reason: `Move ${entry} into a command entry, such as scripts/check/main.ts (ST-31)`,
        });
      }
    }
  }
});

/** Check direct command declarations independently of the filename used for lint selection. */
export const checkProgramScopes = Effect.fn('checkProgramScopes')(function* ({
  contracts,
  files,
  ruleFiles,
}: ProgramScopesInput): Effect.fn.Return<void, GenerateFailed> {
  const isEntry = yield* scopeOf({ contracts, name: 'code-script-entry-points' });
  const isOutput = yield* scopeOf({ contracts, name: 'cli-output-channels' });
  const layoutRules = CONTRACTS['code-script-entry-points'].rules.filter((rule) => rule.name !== 'script-entry-name');

  yield* checkDeclaredEntries({ files, isEntry });

  for (const path of files.filter((file) => file.endsWith('.ts'))) {
    if (outputRoles.some((glob) => matchesGlob(path, glob)) && !isOutput(path)) {
      return yield* new GenerateFailed({
        step: GenerateStep.Read,
        path,
        reason: 'Include the output owner in cli-output-channels (CP-05)',
      });
    }

    if (basename(path) !== 'main.ts' || matchesGlob(path, '**/.storybook/main.ts')) {
      continue;
    }

    const worker = FILE_ROLES[FileRole.WorkerModule].some((glob) => matchesGlob(path, glob));
    const covered = layoutRules.every(({ name }) => {
      const rule = ruleFiles.find((entry) => entry.id === name);

      return rule !== undefined && isScanned({ path, files: rule.files, ignores: rule.ignores }) !== worker;
    });

    if (!isEntry(path) || !covered) {
      return yield* new GenerateFailed({
        step: GenerateStep.Read,
        path,
        reason: 'Cover the command entry with contract 039 and its script rules (ST-31)',
      });
    }
  }
});
