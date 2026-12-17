---
id: code-conditional-expressions
kind: function
owner: mechane
replaces:
  early-exit: ["code-guard-clauses#early-exit"]
governs:
  - "**/*.ts"
---

# Guards and conditional expressions

### Rules

Guard at the first point a condition makes the remaining function or iteration inapplicable, including after awaited
reads. Use a permitted early exit. Brace branches and loops. Invert a final `if` without `else` above
`trailingIfStatements`, counting all nested statements. No `else` after an unconditional exit anywhere in a chain,
lone `if` in an `else`, negated whole condition with block alternative, trailing `continue` or `else` containing
only `continue`. Branches that both continue work may use `else`. Use binding guards for external patterns where
supported and exhaustive dispatch for owned sets (013).

SC-01 forbids ternaries, branch-filled `let` and simulated choices through logical operators. Conditional types
retain ST-19 placement. Use `Match.valueTags` for tagged unions, final exhaustive switches without defaults for
members, `Record<Set, Value>` for constant maps and `Option.getOrElse` or `Option.match` for optional choices.
Tables hold values or functions without eager calls.

Keep `&&`, `||` and `??` together under `logicalOperators`, including nested chains. Count callees, arguments,
object values, function-expression bodies and named markup attributes and children separately. Count arrows,
constructor arguments, array elements, template substitutions and fragment children with the surrounding chain.
Split with predicates, named booleans or guards. No wrapper calls merely to reset counting.

Extract alternative markup into a component returning each branch via `if` or exhaustive `switch`. Render optional
markup with one `&&` child at the caller. No complementary siblings or boolean prop deciding a null return. Only
mounted elements preserving state or animating out may take visibility props and hide with styles.

### Checks

Run `mise -C workspaces/core run lint` from the factory root. Verify rejection wherever supported, especially `else`
after throw and `else if` after return. Search ternaries and `&&` before `||`. Check each choice, markup branch,
wrapper and uncounted expression against these forms and the configured maximum. Does preceding work produce the
guarded value? Can an early exit flatten the rest of a function or loop?

### Local adaptations

For other pure choices use a typed const initialized by a synchronous zero-argument IIFE with only guards, local
constants and one final return. No loops, `let`, `await` or `yield`. Use a named chooser in cases and Match arms,
for reuse or independent behavior. It only chooses and returns. Effectful choices use `Effect.fn`. Passed callbacks
are distinct from IIFEs. Native optional chaining and nullish defaults require declared absence (111), never failed
reads.

Leave shipped IIFE rules and SonarJS plugin unloaded (§5.2). They conflict with SC-01 and the JavaScript plugin
decision. Review IIFE form and counts. `logical-conditional` checks `&&` before `||` or `??`. Check direct statements against
`trailingIfStatements` by hand and review deeper nesting. Keep `no-else-return` with `allowElseIf:
false`, `no-lonely-if`, `no-negated-condition` and `no-continue`.

Generators return values directly, perform synchronous work directly and fail with `return yield* new Failure(...)`.
Reject yielded `Effect.fail`, `succeed`, `void` and redundant `sync`. Reserve Effect-returning forms for required
callbacks including Match arms, `catchTags`, `orElse`, entry `Effect.catch`, `acquireRelease`, `resume`,
`Deferred.doneUnsafe` and schema defaults. A typed callback const may supply an object table or `Effect.catch` by
name, including an exported module const consumed by another file’s table. Other typed operations and locally called
ones use `Effect.fn`.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `trailingIfStatements` 2; `logicalOperators` 2.
- ast-grep `generator-guard` (EF-04): enforced in phase F3
- ast-grep `succeed-in-generator` (EF-04): enforced in phase F3
- ast-grep `sync-in-generator` (EF-04): enforced in phase F3
- ast-grep `logical-conditional` (EF-21): enforced

<!-- End of the generated block. -->

## A multi-branch decision is expressed through explicit branches. {#explicit-branches}

Derived from this contract’s Rules and Local adaptations.

## An inapplicable path exits once the determining condition is known. {#early-exit}

Derived from this contract’s Rules and Local adaptations.
