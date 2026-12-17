---
id: code-typescript-module-state
kind: machine
owner: mechane
governs:
  - "**/*.ts"
---

# Module state

### Rules

Keep module and static state immutable after loading. Store caches in their lifetime owner’s object or closure.
Local construction before return remains local. Servers remain covered.

Use `as const` for read-only object and array literals with `satisfies` when checking a shape, or retain a read-only
annotation. Keep nested arrays read-only. `Object.freeze` is shallow. Primitive constants and call results need no
assertion, including literal call arguments. Widen at reads and copy arrays for mutable dependency inputs. Annotate
module collections `ReadonlySet` or `ReadonlyMap`. Neither a const assertion nor `satisfies` protects collections.
Follow 034 for suppressions.

### Checks

Run lint from the factory root. Check module literals lacking `as const` or using annotations for deep read-only
types. Confirm rejection of a module-level `Set` without `ReadonlySet`.
For each module-level value or static class field a change adds that the lint passes, such as a value that a factory
returns, can code change it after the module loads?
For each cache a change adds, which object or closure owns it, and does the cache end when that owner ends?
For each wider type a change writes for a module constant's value, is it stated where the value is read rather than
on the constant or through an assertion?
Does a change widen the declared script and test path pattern to cover a file that serves requests?

### Local adaptations

Keep `module-mutable-binding` and `module-collection-type` across packages including programs and smoke support,
exempting only CLI generators in `packages/node/cli/scripts`. Run `set-collection-type` everywhere to correct
`ReadonlyArray` annotations after `unicorn/prefer-set-has` rewrites. Read-only annotations remain valid at 94f2d0f.
Leave shipped assets unloaded until a separate rollout of v11’s const-assertion-only syntax.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `module-collection-type` (ST-33): enforced
- ast-grep `set-collection-type` (ST-33): enforced in phase D
- ast-grep `module-mutable-binding` (ST-33): enforced

<!-- End of the generated block. -->

## Runtime state belongs to its explicit owner and lifetime. {#state-lifetime}

Derived from this contract’s Rules and Local adaptations.
