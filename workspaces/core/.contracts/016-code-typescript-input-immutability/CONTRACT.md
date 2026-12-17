---
id: code-typescript-input-immutability
kind: function
owner: mechane
governs:
  - "**/*.ts"
---

# Immutable inputs

### Rules

Never mutate parameters, nested fields, collections or aliases, including through mutating methods or
`Object.assign` targets. Use `toSorted` and `toReversed` even when discarding the result. Pass copies to
dependencies requiring mutable arrays. Preserve required Effect types and dependency types without read-only forms.

Use readonly members throughout, including nested and public types, parameters, returns, aliases and module values.
A function may build its own local collection before returning a read-only view. Methods may manage private instance
state. Neither permits changing caller data. Follow 034 for site suppressions.

### Checks

Run lint from the factory root. Reject `lines: Line[]`, mutable `Array<Line>` outside the local exception and
`delete copy.secret`. Review forms beyond lint coverage.
From the package directory, run the package's type check.
For each value a change modifies in place, did the same function create it?
For each mutable array type a change writes in a local's or a private field's annotation, does only that function or
class fill the array?
For each array type and parameter property that the lint does not reach, such as an array's element that is itself
an array or the `invoice` in `{ invoice: Invoice }`, is it written `readonly`?
For each copy a change passes to a dependency, does the dependency's declared type require a mutable array?
For each environment variable a test changes or deletes, does the test restore its earlier value or absence one
variable at a time, never by replacing the environment object?

### Local adaptations

TD-05/06 use `ReadonlyArray`, `ReadonlySet`, `ReadonlyMap`, readonly tuples and `Readonly<Record<…>>`. Only
function-local const annotations and call type arguments there may use mutable collections including `Array<T>`.
Mutable local object literals may track owned lifetime state such as shutdown handles. Expose operations or a
read-only view. No mutable public records or shared globals.

Only `console-data/src/collections.ts` may write a validated TanStack update draft and delete a canonical row via
`Collection.delete`, with one `parameter-mutation` suppression each. An explicitly typed
`DurableObjectTransaction.delete` deletes persisted keys only in stores.

Keep parameter/property, collection and sort/reverse checks. At 94f2d0f the delete-operator and deep
dependency-wrapper additions remain deferred. Leave shipped assets unloaded because they combine these additions
with conflicting array spelling. Prefer rest destructuring for omitted keys (computed for dynamic names) and filter
lookup entries. Restore changed test environment variables individually without replacing the environment object.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `no-param-reassign` (EF-23): enforced, `["error",{"props":true}]`
- oxlint `unicorn/no-array-sort` (EF-23): enforced in phase A, `["error",{"allowExpressionStatement":false}]`
- oxlint `unicorn/no-array-reverse` (EF-23): enforced in phase A, `["error",{"allowExpressionStatement":false}]`
- ast-grep `parameter-mutation` (EF-23): enforced
- ast-grep `readonly-type-members` (TD-06): enforced in phase D
- ast-grep `readonly-collections` (TD-06): enforced in phase D

<!-- End of the generated block. -->

## A function preserves its caller's inputs unless it is an authorized mutation owner. {#input-preservation}

Derived from this contract’s Rules and Local adaptations.
