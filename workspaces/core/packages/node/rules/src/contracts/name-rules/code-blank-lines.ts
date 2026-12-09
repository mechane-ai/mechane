import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Formatting owns blank lines; the custom blank-lines normalizer is retired under contract 010-verification-budget. */
export const codeBlankLines = { values: {}, rules: [] } as const satisfies ContractEnforcement;
