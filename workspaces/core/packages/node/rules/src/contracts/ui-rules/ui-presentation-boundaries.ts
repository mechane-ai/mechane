import { ADOPTED, CRUISER_DEFAULTS } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/** Browser apps compose published `@mechane-ai/elements` controls instead of importing UI SDK internals directly. */
export const uiPresentationBoundaries = {
  values: {},
  rules: [
    {
      ...CRUISER_DEFAULTS,
      ...ADOPTED,
      name: 'ui-sdk-element-owner',
      comment:
        'Compose mechane elements controls, such as `Button` from `@mechane-ai/elements`; the family owns UI SDK behavior',
      from: { path: '^packages/browser/' },
      to: { path: 'node_modules/@ui-sdk/' },
      standard: '065',
    },
  ],
} as const satisfies ContractEnforcement;
