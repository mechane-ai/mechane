import { CONTRACTS } from '../contracts.ts';
import type { GeneratedFile } from '../types.ts';
import { utilityFile } from './utility-file.ts';

/** The ast-grep utilities that carry the registry's remaining word lists into authored rules. */
export function astGrepUtilities(): ReadonlyArray<GeneratedFile> {
  const deniedIdentifiers = CONTRACTS['code-module-structure-and-control-flow'].values.deniedIdentifiers;

  return [
    utilityFile({
      utility: 'native-denied-name',
      key: 'regex',
      value: `^(${deniedIdentifiers.join('|')})$`,
      language: 'TypeScript',
    }),
  ];
}
