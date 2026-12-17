---
id: code-typescript-call-arguments
kind: function
owner: mechane
governs:
  - "**/*.ts"
---

# Call arguments and callbacks

### Rules

Bind inner calls, constructors and awaits before passing their values to calls or constructors. Count every nested
argument expression including fields, arrays, operators, spreads, assertions and template placeholders. Receiver
chains count as one call. Tagged templates are templates. Restart inside functions, classes and embedded markup.

A direct `pipe` or `.pipe` step may be one call without nested argument calls, constructors or awaits. Bind steps as
statements for branches or earlier results beyond the current input. Leave pipeline spacing to the formatter. Bind
awaited and yielded values before reading properties, indexing or invoking methods, even through parentheses and
assertions. Destructuring counts.

Review function fields, methods and elements at every object and array depth, restarting at intervening calls,
functions, classes and markup. Accessors stay in place. Apply 015 and SC-02/03 to inline and named callbacks. Follow
034 for suppressions.

### Checks

Run `mise -C workspaces/core run lint` from the factory root. Check awaited-member diagnostics and review nested calls.
Inspect nested arguments against pipeline and schema exceptions. Review control flow and earlier inputs, every
callback’s placement and all await and yield member reads including indirect forms.

### Local adaptations

Load shipped no-await-expression-member and review `yield*` directly. Contract 015 supplies shipped `func-style`
with typed callbacks and `Effect.fn` constants permitted. Contextually typed local callbacks may remain inline,
including argument-object fields. Leave shipped argument-object rules unloaded.

Review nested calls manually. Any restored `nested-call` copy must pin `derivedFrom` to the reviewed call-arguments
asset under 110. `rules:check` requires review on hash change. Permit `schemas.ts`, concept schemas files and schema declarations
anywhere, including `Schema.*`, `wireStruct`, `renamedWireStruct` constants and tagged-error classes. No blanket
exemption for unrelated errors-file code.

Permit entity `make` directly around `randomUUID()` or `crypto.randomUUID()` (044). E6 may construct one tagged
failure with `String(cause)` as its only nested call. E8 permits trailing entry `Effect.catch` handlers and `(run,
input) => Effect.catch(run, (failure) => …)` with call-only arrows. Native SDK and presentation roles allow readable
nested schemas, values and contextual callbacks (111). Bind where an operation or owner becomes clearer.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- asset `assets/oxlint/oxlintrc.json` `unicorn/no-await-expression-member` (064): enforced in phase D, `"error"`

<!-- End of the generated block. -->

## Callers bind nested expressions where the applicable argument rules require it. {#nested-expressions}

Derived from this contract’s Rules and Local adaptations.
