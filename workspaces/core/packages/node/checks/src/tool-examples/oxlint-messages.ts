import { WORKSPACE_FOLDER, writeTextFile } from '@mechane/checks-kernel';
import type { ChecksFailure } from '@mechane/checks-kernel';
import { RuleTool } from '@mechane/rule-shapes';
import type { OxlintRule } from '@mechane/rule-shapes';
import { CONTRACTS, REGISTERED_RULES } from '@mechane/rules';
import { Effect } from 'effect';
import type { Scope } from 'effect';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { examplesFolder } from './examples-folder.ts';
import { flaggedFiles } from './flagged-files.ts';
import { oxlintExampleMessages } from './oxlint-example-messages.ts';
import type { OxlintExample } from './types.ts';

/** The compiler configuration the examples' folder holds, which a type-aware rule reads. */
const COMPILER_CONFIGURATION = 'tsconfig.json';

/** The program the examples check in: the workspace's compiler options over every file of their folder. */
const EXAMPLES_PROGRAM = {
  extends: join(WORKSPACE_FOLDER, 'tsconfig.base.json'),
  compilerOptions: { jsx: 'react-jsx' },
  include: ['*.ts', '*.tsx'],
} as const;

/** The examples load the repository's plugins while configuring each rule on its own. */
const EXAMPLES_SETTINGS = {
  plugins: CONTRACTS['code-lint-suppressions'].values.oxlint.plugins,
  options: { typeAware: true },
} as const;

type OxlintMessagesInput = { readonly inherited: Readonly<Record<string, string>> };

type ExampleLanguage = { readonly extension: string; readonly plugins: ReadonlyArray<string> };

/** An oxlint rule with examples, its place among them, the examples' folder, and the variables oxlint inherits. */
type RuleMessagesInput = {
  readonly rule: OxlintRule;
  readonly place: number;
  readonly folder: string;
  readonly inherited: Readonly<Record<string, string>>;
};

/** What one rule's run over its examples shows: each example it misjudges. */
const ruleMessages = Effect.fn('ruleMessages')(function* ({
  rule,
  place,
  folder,
  inherited,
}: RuleMessagesInput): Effect.fn.Return<ReadonlyArray<string>, ChecksFailure> {
  const placeName = String(place);
  const ruleFolder = join(folder, placeName);
  const configuration = join(ruleFolder, 'oxlint.json');

  const language: ExampleLanguage = (() => {
    if (rule.name.startsWith('react/')) {
      return {
        extension: '.tsx',
        plugins: [...EXAMPLES_SETTINGS.plugins, ...CONTRACTS['ui-react-interaction-ownership'].values.plugins],
      };
    }

    return { extension: '.ts', plugins: EXAMPLES_SETTINGS.plugins };
  })();

  /** A violation example, written to the file its place names. */
  const violationExample: (text: string, index: number) => OxlintExample = (text, index) => ({
    path: join(ruleFolder, `violation-${String(index)}${language.extension}`),
    text,
    isViolation: true,
  });

  /** An allowed example, written to the file its place names. */
  const allowedExample: (text: string, index: number) => OxlintExample = (text, index) => ({
    path: join(ruleFolder, `allowed-${String(index)}${language.extension}`),
    text,
    isViolation: false,
  });

  const examples = [...rule.violation.map(violationExample), ...rule.allowed.map(allowedExample)];

  const compilerPath = join(ruleFolder, COMPILER_CONFIGURATION);
  const compilerText = JSON.stringify(EXAMPLES_PROGRAM);

  yield* writeTextFile({ path: compilerPath, text: compilerText });
  yield* writeTextFile({
    path: configuration,
    text: JSON.stringify({ ...EXAMPLES_SETTINGS, plugins: language.plugins, rules: { [rule.name]: rule.value } }),
  });
  yield* Effect.forEach(examples, ({ path, text }) => writeTextFile({ path, text }), { concurrency: 1 });

  const flagged = yield* flaggedFiles({ rule, configuration, paths: examples.map(({ path }) => path), inherited });

  return examples.flatMap((example) => oxlintExampleMessages({ name: rule.name, example, flagged }));
});

/**
 * Each oxlint rule that misjudges one of its examples (TS-05): it must flag each violation and pass each allowed
 * example. The examples check in a temporary folder with the workspace's compiler options, and each rule runs alone
 * over its own with type information. A nursery rule that changes in an oxlint release then fails the check (TD-08).
 */
export const oxlintMessages = Effect.fn('oxlintMessages')(function* ({
  inherited,
}: OxlintMessagesInput): Effect.fn.Return<ReadonlyArray<string>, ChecksFailure, Scope.Scope> {
  const rules = REGISTERED_RULES.map(({ rule }) => rule)
    .filter((rule) => rule.tool === RuleTool.Oxlint)
    .filter(({ violation, allowed }) => violation.length + allowed.length > 0);

  const folder = yield* examplesFolder();

  /** One rule's messages, its examples' files named for its place among the rules. */
  const placedMessages: (rule: OxlintRule, place: number) => Effect.Effect<ReadonlyArray<string>, ChecksFailure> = (
    rule,
    place,
  ) => ruleMessages({ rule, place, folder, inherited });

  const parallelism = availableParallelism();
  const messages = yield* Effect.forEach(rules, placedMessages, { concurrency: parallelism });

  return messages.flat();
}, Effect.scoped);
