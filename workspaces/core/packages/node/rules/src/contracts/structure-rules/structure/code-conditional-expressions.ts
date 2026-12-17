import { ADOPTED, AST_GREP_DEFAULTS, FileRole, RolloutPhase, RuleStatus } from '@mechane/rule-shapes';
import type { ContractEnforcement } from '@mechane/rule-shapes';

export const codeConditionalExpressions = {
  values: { trailingIfStatements: 2, logicalOperators: 2 },
  rules: [
    {
      ...AST_GREP_DEFAULTS,
      name: 'generator-guard',
      standard: 'EF-04',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.EffectDialect,
      violation: [
        "const read = Effect.fn('read')(function* () { return yield* Effect.fail(new MechNotFound({ mechId })); });",
      ],
      allowed: ["const read = Effect.fn('read')(function* () { return yield* new MechNotFound({ mechId }); });"],
    },
    {
      ...AST_GREP_DEFAULTS,
      name: 'succeed-in-generator',
      standard: 'EF-04',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.EffectDialect,
      violation: [
        "const read = Effect.fn('read')(function* () { return yield* Effect.succeed(1); });",
        'const readCount: ReadCount = () => Effect.succeed(1); const count = readCount();',
        "const doubled = Effect.fn('doubled')(function* ({ items }: DoubledInput) { const double: (item: number) => Effect.Effect<number> = (item) => Effect.succeed(item + item); return yield* Effect.forEach(items, double); });",
        "const read = Effect.fn('read')(function* () { yield* Effect.void; });",
        "const read = Effect.fn('read')(function* () { return Effect.void; });",
        'const release: Release = () => Effect.void; release();',
        "const read = Effect.fn('read')(function* () { return yield* (Effect.void); });",
        'const release: Release = () => (Effect.void); release();',
        'const readCount: ReadCount = () => Effect.succeed(1); const readers: Readers = { readCount }; const count = readCount();',
      ],
      allowed: [
        "const read = Effect.fn('read')(function* () { return 1; });",
        'Effect.catchTags({ MechNotFound: () => Effect.succeed(0) });',
        'export const health: (input: HealthInput) => Effect.Effect<Health> = () => Effect.succeed(HEALTH);',
        'const fallback: (failure: ReadFailure) => Effect.Effect<number> = () => Effect.succeed(0); const count = Effect.catch(readCount(), fallback);',
        'const capability: Capability = { release: Effect.void };',
        "const target = Effect.fn('target')(function* () { return yield* acquireTarget({ release: Effect.void }); });",
        "Effect.catchTag('MechNotFound', () => Effect.succeed(0));",
        "Effect.catchTag('ReadFailed', (failure) => Effect.fail(failure));",
        "const fallback: ReadFailureHandler = (failure) => Effect.fail(failure); const attempt = Effect.catchTag('ReadFailed', fallback);",
        'const fallback: ReadFailureHandler = (failure) => Effect.fail(failure); Effect.catchTags({ ReadFailed: fallback });',
        'const onFailure: ReadFailureHandler = (failure) => Effect.fail(failure); Effect.catchTags({ onFailure });',
        'const observe: ReadFailureObserver = (failure) => Effect.void; Effect.tapError(observe);',
        'Effect.tapError((failure) => Effect.void);',
        "const openEnvironment: EvalSuite['openEnvironment'] = () => Effect.succeed(environment); const adapter: EvalSuite = { openEnvironment };",
      ],
    },
    {
      ...AST_GREP_DEFAULTS,
      name: 'sync-in-generator',
      standard: 'EF-04',
      status: RuleStatus.Enforced,
      phase: RolloutPhase.EffectDialect,
      violation: [
        "const write = Effect.fn('write')(function* () { yield* Effect.sync(() => print()); });",
        'const writeLine: WriteLine = ({ line }) => Effect.sync(() => print({ line })); lines.forEach(writeLine);',
      ],
      allowed: [
        "const write = Effect.fn('write')(function* () { print(); });",
        'const writeLine: WriteLine = ({ line }) => Effect.sync(() => print({ line })); const WRITERS: Writers = { line: writeLine };',
      ],
    },
    {
      ...AST_GREP_DEFAULTS,
      ...ADOPTED,
      name: 'logical-conditional',
      exemptRoles: [FileRole.Browser],
      standard: 'EF-21',
      violation: ['const value = (isReady && total) || fallback;', 'const value = isReady && total ?? fallback;'],
      allowed: ['const isDone = isReady && hasTotal;'],
    },
  ],
} as const satisfies ContractEnforcement;
