import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Latency budgets, rule admission discipline, and UI verification pyramid are enforced through review and CI timings. */
export const verificationBudget = { values: {}, rules: [] } as const satisfies ContractEnforcement;
