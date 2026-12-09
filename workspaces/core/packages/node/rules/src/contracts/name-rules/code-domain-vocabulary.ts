import type { ContractEnforcement } from '@mechane/rule-shapes';

/** The words that date a name, which no name may hold. */
const VALUES = { historyWords: ['old', 'new', 'legacy', 'deprecated', 'v2', 'temp'] } as const;

/** Domain vocabulary is reviewed rather than enforced via micro-style owned scans. */
export const codeDomainVocabulary = { values: VALUES, rules: [] } as const satisfies ContractEnforcement;
