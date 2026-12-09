import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Function argument style is reviewed rather than enforced via micro-style AST rules. */
export const codeTypescriptFunctionArguments = { values: {}, rules: [] } as const satisfies ContractEnforcement;
