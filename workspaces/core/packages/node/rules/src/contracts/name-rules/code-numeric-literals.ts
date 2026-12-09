import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Numeric literal naming is reviewed rather than enforced via micro-style AST rules. */
export const codeNumericLiterals = { values: {}, rules: [] } as const satisfies ContractEnforcement;
