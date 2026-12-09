import type { ContractEnforcement } from '@mechane/rule-shapes';

/** The sentences a doc comment may hold, and the words each may hold. */
const VALUES = {
  docSentences: 3,
  docSentenceWords: 30,
  publicEntrypoints: [
    'packages/node/eval/src/index.ts',
    'packages/shared/client/src/index.ts',
    'packages/shared/client/src/presentation/index.ts',
    'packages/shared/protocol/src/index.ts',
    'packages/shared/presentation/src/index.ts',
    'packages/shared/releases/src/index.ts',
    'packages/shared/managed-protocol/src/index.ts',
  ],
  componentFiles: ['packages/browser/**/*.tsx', 'packages/browser/elements/packages/**/*.{ts,tsx}'],
} as const;

/** Comment prose quality is reviewed rather than enforced via micro-style owned scans. */
export const codeCommentContent = { values: VALUES, rules: [] } as const satisfies ContractEnforcement;
