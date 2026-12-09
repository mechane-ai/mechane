import { InstalledAsset, OXLINT_DEFAULTS, RolloutPhase, RuleStatus, Severity } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/** What enforces `code-typescript-call-arguments`: the awaited-member rule of its shipped oxlint file. */
export const codeTypescriptCallArguments = {
  values: {},
  rules: [
    {
      ...OXLINT_DEFAULTS,
      name: 'unicorn/no-await-expression-member',
      asset: InstalledAsset.Oxlint,
      value: Severity.Error,
      standard: '064',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.Fixers,
    },
  ],
} as const satisfies ContractEnforcement;
