import { AST_GREP_DEFAULTS, OXLINT_DEFAULTS, RolloutPhase, RuleStatus, Severity } from '@mechane/rule-shapes';

/**
 * The rules of how `code-module-structure-and-control-flow` writes a function: never as a pass-through of its
 * parameters, and after the class it reads. It repeats with a loop rather than calling itself.
 */
export const FUNCTION_FORM_RULES = [
  {
    ...AST_GREP_DEFAULTS,
    name: 'loop-recursion',
    maxSuppressions: 1,
    standard: 'EF-18',
    status: RuleStatus.Enforced,
    phase: RolloutPhase.EffectDialect,
    violation: [
      'function walk({ node }: WalkInput): void { for (const child of node.children) { walk({ node: child }); } }',
    ],
    allowed: [
      'function walk({ root }: WalkInput): void { const pending = [root]; while (pending.length > 0) { pending.push(...pending.pop().children); } }',
    ],
  },
  {
    ...OXLINT_DEFAULTS,
    name: 'no-use-before-define',
    value: [
      Severity.Error,
      { functions: false, classes: true, variables: false, typedefs: false, ignoreTypeReferences: true },
    ],
    standard: 'ST-29',
    status: RuleStatus.Enforced,
    phase: RolloutPhase.Proof,
  },
] as const;
