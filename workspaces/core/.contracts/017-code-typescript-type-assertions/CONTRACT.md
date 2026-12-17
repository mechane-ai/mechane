---
id: code-typescript-type-assertions
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Assertion containment

### Rules

Never write casts, non-null assertions, `any`, explicit predicates or assertion signatures. Treat inferred `any` as
unknown. No reads, calls or transmission as a narrower type. Allow `as const`, compiler-followed narrowing, inferred
predicates and dependency assertions that throw in tests and scripts. Validate unknowns with schema-generated guards
and decode boundaries under 025.

Annotate declarations or bind annotated constants. Reserve `satisfies` for consumers of narrower inference,
including story metadata, literal keys, runtime default exports and module literals (021). Model state-specific
fields as required in discriminated variants. Never default away a broken invariant. Narrow or use one accessor per
record kind that fails as a defect identifying the missing record. Caller-supplied lookup misses follow 024.

Never declare or supply a type parameter used only in a return, even nested. Decode results. Exceptions cover base
self types, checked service interfaces and empty collections whose subsequent insertions are checked. Apply 034
throughout source, scripts and tests.

### Checks

Run `mise -C workspaces/core run lint` at the factory root. Confirm rejection of casts, predicates, unsafe use,
non-null assertions and return-only generics. Inspect every `satisfies` consumer, implicit any flow, nested generic
declaration and supplied type argument. Trace optional reads, narrowing and missing-record defects. Check all
suppression sites against their exact boundaries.

### Local adaptations

Decode store rows with `Schema.decodeUnknownSync`. Invalid owned rows are defects. Keep the 94f2d0f assertion and
predicate checks. Review `satisfies` manually because the shipped warning inventory conflicts with 110. Leave those
assets unloaded.

Each exception is site-bound and budgeted.

- Sandbox testing permits one map assertion for Cloudflare generic overloads in `native-container.ts` and one Node
  SQLite adaptation in `store/sqlite-store.ts`. Preserve statements, bindings, real transactions, both lint rules
  and public production SDK types.
- Records `wireKeys` has one string transformation assertion under `consistent-type-assertions` and
  `no-unsafe-type-assertion`. `WireKeys` types the derived key map.
- Console cache `store/storage.ts` forwards the native `execute<Row>` result without assertion. Only that
  return-only generic is exempt.
- Runtime `operations/validated-operation.ts` permits `isInput` only when generated parameter, query and body guards
  all pass before dispatch. TypeScript cannot infer the generic intersection.
- Runtime `actor/records.ts` permits `nativeId` to check positive safe integers for retained nominal Pi IDs lacking
  a public decoder. Neither predicate permits casts, unchecked IDs, private imports, `any` or schema-free product
  parsing.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `typescript/consistent-type-assertions` (TD-07): enforced, `["error",{"assertionStyle":"never"}]`
- oxlint `typescript/no-unsafe-type-assertion` (TD-07): enforced, `"error"`
- oxlint `typescript/no-non-null-assertion` (TD-07): enforced, `"error"`
- oxlint `typescript/no-explicit-any` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unsafe-member-access` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unsafe-call` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unsafe-assignment` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unsafe-return` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unsafe-argument` (TD-07): enforced, `"error"`
- oxlint `typescript/no-unnecessary-type-parameters` (TD-07): enforced, `"error"`
- ast-grep `return-only-type-parameter` (TD-07): enforced
- ast-grep `type-predicate` (TD-07): enforced

<!-- End of the generated block. -->

## A boundary validates an unknown value before consumers rely on its type. {#boundary-validation}

Derived from this contract’s Rules and Local adaptations.
