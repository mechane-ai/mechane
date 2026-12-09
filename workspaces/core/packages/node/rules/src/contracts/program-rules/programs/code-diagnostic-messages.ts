import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Diagnostic message punctuation is reviewed rather than enforced via micro-style AST rules. */
export const codeDiagnosticMessages = { values: {}, rules: [] } as const satisfies ContractEnforcement;
