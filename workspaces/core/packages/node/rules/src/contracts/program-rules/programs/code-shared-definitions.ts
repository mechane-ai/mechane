import type { ContractEnforcement } from '@mechane/rule-shapes';

/** The length a regular expression must reach before two files may not both write it, and the tests that may. */
const VALUES = { patternChars: 12, testRoots: ['packages/node/smoke/src', 'packages/node/testing/src'] } as const;

/** Shared definitions are reviewed rather than enforced via micro-style regex scans. */
export const codeSharedDefinitions = { values: VALUES, rules: [] } as const satisfies ContractEnforcement;
