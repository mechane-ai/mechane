import type { ContractEnforcement } from '@mechane/rule-shapes';

/**
 * The words a sentence may hold, and the sentences a paragraph may hold, in every budgeted document and in each
 * document no word budget bounds, such as the runbook.
 */
const VALUES = { sentenceWords: 30, paragraphSentences: 5, unbudgetedDocuments: ['.config/runbook.md'] } as const;

/** Prose style is reviewed rather than enforced via micro-style sentence counters. */
export const docsProseStyle = { values: VALUES, rules: [] } as const satisfies ContractEnforcement;
