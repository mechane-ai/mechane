import type { ContractEnforcement } from '@mechane/rule-shapes';

/** StyleX composition is verified by the compiler and browser review rather than micro-style AST rules. */
export const uiStylexComposition = { values: {}, rules: [] } as const satisfies ContractEnforcement;
