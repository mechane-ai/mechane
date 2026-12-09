import { BOOLEAN_PREFIXES } from '@mechane/records';
import type { ContractEnforcement } from '@mechane/rule-shapes';

/**
 * The prefixes that start a boolean's name: a predicate's, which the protocol's wire keys drop, and an option's. The
 * protocol declares the predicate prefixes because its wire keys need them at run time.
 */
const VALUES = {
  predicatePrefixes: BOOLEAN_PREFIXES,
  optionPrefixes: ['include', 'allow', 'skip', 'keep', 'use', 'show', 'hide'],
  nativeAttributes: [
    'autoFocus',
    'checked',
    'defaultChecked',
    'defaultOpen',
    'disabled',
    'hidden',
    'inert',
    'indeterminate',
    'modal',
    'multiple',
    'open',
    'readOnly',
    'required',
  ],
  keyboardModifiers: ['mod', 'ctrl', 'alt', 'shift', 'meta'],
  externalProperties: ['run_worker_first', 'self_grading'],
} as const;

/** Boolean naming guidance is reviewed rather than enforced via micro-style AST rules. */
export const codeBooleanNames = { values: VALUES, rules: [] } as const satisfies ContractEnforcement;
