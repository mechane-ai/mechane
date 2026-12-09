import { ADOPTED, AST_GREP_DEFAULTS, FileRole } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/** What enforces `code-conditional-expressions`: no imitation of a conditional with `&&` and `||`. */
export const codeConditionalExpressions = {
  values: { logicalOperators: 2 },
  rules: [
    {
      ...AST_GREP_DEFAULTS,
      ...ADOPTED,
      name: 'logical-conditional',
      exemptRoles: [FileRole.Browser],
      standard: 'EF-21',
      violation: ['const value = (isReady && total) || fallback;', 'const value = isReady && total ?? fallback;'],
      allowed: ['const isDone = isReady && hasTotal;'],
    },
  ],
} as const satisfies ContractEnforcement;
