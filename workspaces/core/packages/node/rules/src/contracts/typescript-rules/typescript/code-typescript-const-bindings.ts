import { ADOPTED, InstalledAsset, OXLINT_DEFAULTS, RuleFix, Severity } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/** What enforces `code-typescript-const-bindings`: `const`, no `var`, function style, and no `++`. */
export const codeTypescriptConstBindings = {
  values: {},
  rules: [
    {
      ...OXLINT_DEFAULTS,
      ...ADOPTED,
      name: 'func-style',
      asset: InstalledAsset.Oxlint,
      value: [Severity.Error, 'declaration', { allowTypeAnnotation: true }],
      standard: 'SC-03',
    },
    {
      ...OXLINT_DEFAULTS,
      ...ADOPTED,
      name: 'no-plusplus',
      asset: InstalledAsset.Oxlint,
      value: [Severity.Error, { allowForLoopAfterthoughts: false }],
      standard: '015',
    },
    { ...OXLINT_DEFAULTS, ...ADOPTED, name: 'no-var', fix: RuleFix.Oxlint, value: Severity.Error, standard: 'EF-22' },
    {
      ...OXLINT_DEFAULTS,
      ...ADOPTED,
      name: 'prefer-const',
      fix: RuleFix.Oxlint,
      value: Severity.Error,
      standard: 'EF-22',
    },
  ],
} as const satisfies ContractEnforcement;
