---
id: code-typescript-const-bindings
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# TypeScript bindings

### Rules

Declare each binding separately. Use `const` unless reassigned. Never use `var`, `++` or `--`, even on properties or
loop updates. Destructure same-name properties (arrays excepted). Initialize `let` with its first real value.
Reserve reassignment for a value carried between iterations of the same loop. Fresh body or for-of/in bindings do
not qualify. Keep carry in its own binding. Apply SC-08 to steps and any local closed-set record updates.

Never fill a variable in branches or a try block. Return the chosen value or a typed failure. Bind functions as
declarations or function-typed consts. `any`, `unknown`, assertions and `satisfies` do not provide that annotation.
Call results take their declared type. Preserve contextual forms under 111 and apply 034 to suppressions.

### Checks

Run lint from the factory root. Reject an uninitialized `let` and reassignment in a plain `if` branch in review
where lint does not catch them.
Confirm that the same run rejects an unannotated function constant and `index++` in a `for` loop's update clause.
For each function a change adds to choose a value, does it only choose and return that value?
For each `let` a change reassigns inside a loop or nested function, does the loop carry it, or does other code call
the function?
For each `let` or increment suppression a change adds, does it meet `code-lint-suppressions`?
For each function a change binds to a variable, including an arrow that uses `this`, is it a function declaration or
a constant annotated with a function type?

### Local adaptations

SC-01 allows a typed constant’s one-time chooser (012). Load the shipped oxlint settings for `func-style` and
`no-plusplus`. Keep `one-var`, `prefer-destructuring`, required initialization and empty-initializer checks. EF-22
remains loop-only even for callbacks. Leave the weaker shipped reassignment asset unloaded and review reassignments
directly.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- asset `assets/oxlint/oxlintrc.json` `func-style` (SC-03): enforced, `["error","declaration",{"allowTypeAnnotation":true}]`
- asset `assets/oxlint/oxlintrc.json` `no-plusplus` (015): enforced, `["error",{"allowForLoopAfterthoughts":false}]`
- oxlint `no-var` (EF-22): enforced, `"error"`
- oxlint `prefer-const` (EF-22): enforced, `"error"`

<!-- End of the generated block. -->

## A TypeScript binding that is never reassigned uses const. {#const-bindings}

Derived from this contract’s Rules and Local adaptations.
