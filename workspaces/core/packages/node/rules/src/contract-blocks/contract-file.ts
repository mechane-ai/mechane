import type { ContractEnforcement, Rule } from '@mechane/rule-shapes';
import { ADAPTATIONS_HEADING, ContractBlock, contractLayout } from '@mechane/rule-shapes';
import { Array, Option, Record, Schema } from 'effect';
import { CONTRACTS } from '../contracts.ts';
import type { ContractText, ExitStatus, GeneratedFile } from '../types.ts';
import { isFlatValue } from './is-flat-value.ts';
import { ruleText } from './rule-text.ts';
import { valueSentence } from './value-sentence.ts';

/** The contract whose block states the CLI's exit statuses, which the generator reads from the command reference. */
const EXIT_STATUS_CONTRACT = 'cli-output-channels';

/** A generated block whose markers do not form a single opening and closing pair. */
class ContractBlockInvalid extends Schema.TaggedError<ContractBlockInvalid>()('ContractBlockInvalid', {
  path: Schema.String,
}) {}

type ContractFileInput = { readonly contract: ContractText; readonly exitStatuses: ReadonlyArray<ExitStatus> };

/** A contract's registry entry, and the facts its block states from the tree. */
type BlockLinesInput = { readonly enforcement: ContractEnforcement; readonly facts: ReadonlyArray<string> };

/** One value of a contract's entry, by its key. */
type ValueEntry = readonly [string, unknown];

/**
 * A contract's file with its generated block at the end of its local adaptations. The block states the values its
 * registry entry declares, the facts it reads from the tree, and the rules that decide it. A contract without local
 * adaptations gains the heading.
 */
export function contractFile({ contract, exitStatuses }: ContractFileInput): ReadonlyArray<GeneratedFile> {
  const { name, path, text } = contract;
  const entries = new Map<string, ContractEnforcement>(Record.toEntries(CONTRACTS));

  const facts: ReadonlyArray<string> = (() => {
    if (name !== EXIT_STATUS_CONTRACT) {
      return [];
    }

    const exitStatusText: (exit: ExitStatus) => string = (exit) => `\`${exit.name}\` ${String(exit.status)}`;

    const statuses = exitStatuses.map(exitStatusText).join(', ');

    return [`The CLI's exit statuses, as its command reference publishes them: ${statuses}.`];
  })();

  const blockFile: (enforcement: ContractEnforcement) => GeneratedFile = (enforcement) => {
    const lines = blockLines({ enforcement, facts });
    const block = [ContractBlock.Start, '', ...lines, '', ContractBlock.End].join('\n');
    const { adaptationsStart, blockMarkers, clauseStart } = contractLayout({ text });

    if (blockMarkers.length > 0) {
      const [start, end, ...extra] = blockMarkers;

      if (start?.marker !== ContractBlock.Start || end?.marker !== ContractBlock.End || extra.length > 0) {
        throw new ContractBlockInvalid({ path });
      }

      const suffix = text.slice(end.offset + ContractBlock.End.length);

      return { path, text: `${text.slice(0, start.offset)}${block}${suffix}` };
    }

    const intro = text.slice(0, Option.getOrUndefined(clauseStart));
    const sections = [intro.trimEnd()];

    if (Option.isNone(adaptationsStart)) {
      sections.push(ADAPTATIONS_HEADING);
    }

    sections.push(block);

    if (Option.isSome(clauseStart)) {
      sections.push(text.slice(clauseStart.value));

      return { path, text: sections.join('\n\n') };
    }

    return { path, text: `${sections.join('\n\n')}\n` };
  };

  return Option.toArray(Option.fromNullishOr(entries.get(name))).map(blockFile);
}

/**
 * The block's paragraphs: the flat values, the values the generated configurations carry, the facts, and one line per
 * rule.
 */
function blockLines({ enforcement, facts }: BlockLinesInput): ReadonlyArray<string> {
  const entries = Record.toEntries(enforcement.values);
  const flat = entries.filter(([, value]) => isFlatValue({ value }));
  const isNested: (entry: ValueEntry) => boolean = ([, value]) => !isFlatValue({ value });
  const keyInCode: (entry: ValueEntry) => string = ([key]) => `\`${key}\``;
  const nested = entries.filter(isNested).map(keyInCode);
  const valueText: (entry: ValueEntry) => string = ([key, value]) => `\`${key}\` ${valueSentence({ value })}`;
  const values = flat.map(valueText);
  const parts: ReadonlyArray<ReadonlyArray<unknown>> = [values, nested, facts, enforcement.rules];

  if (parts.every(Array.isReadonlyArrayEmpty)) {
    return ['No rule of the registry decides this contract; review does.'];
  }

  const valuesLine: (listed: Array.NonEmptyReadonlyArray<string>) => ReadonlyArray<string> = (listed) => [
    `Values: ${listed.join('; ')}.`,
  ];

  const nestedLine: (listed: Array.NonEmptyReadonlyArray<string>) => ReadonlyArray<string> = (listed) => [
    `The generated configurations carry ${listed.join(', ')}.`,
  ];

  const ruleLine: (rule: Rule) => string = (rule) => `- ${ruleText({ rule })}`;

  return [
    ...Array.match(values, { onEmpty: () => [], onNonEmpty: valuesLine }),
    ...Array.match(nested, { onEmpty: () => [], onNonEmpty: nestedLine }),
    ...facts,
    ...enforcement.rules.map(ruleLine),
  ];
}
