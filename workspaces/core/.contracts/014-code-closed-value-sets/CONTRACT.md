---
id: code-closed-value-sets
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Closed sets and HTTP vocabulary

### Rules

Declare each fixed vocabulary once, including stored and wire literals. Use named members for comparisons, choices,
branches, map keys and schemas. Derive lists and types. Freeze shipped migration literals. Give open identifiers
like configured models named types and declare closed subsets for values receiving special treatment.

Compare one member directly. Declare each tested whole set or multi-member subset once as a module-level
`ReadonlySet`. Use its lookup even for two members. No inline collections, comparison chains, patterns or arrays
solely for membership. Use exhaustive cases for narrowing or when constants cannot represent members.

Allow language and protocol constants except the HTTP vocabulary below. Permit compiler-checked error tags in tag
comparisons or handlers and literal keys required by a style compiler only when types reject outsiders. Follow 034
for suppressions.

### Checks

From the factory root run `mise -C workspaces/core run lint`. Check method and status properties, inline lists and
OR chains. Review unreported membership tests, literal comparisons, cases, configured branches, schema derivation
and style key types. Trace every HTTP word including constants, `code` fields and embedded text to its sole
declaration.

### Local adaptations

Use an `as const` member object with a same-name value union. Allow `typeof` results, the empty string and OS
`SUCCESS_STATUS`. Use tagged schema constructors under `hand-written-tag` and members in `Schema.Literal` and
`Schema.Literals` (TD-19). Preserve native SDK discriminants, provider fields and Zod literals without duplicate
enums or renames (111).

SC-12 requires `HttpMethod`, `HttpStatusCode`, `HttpHeader` and `MediaType` in separate concept constants files
exported by `@mechane/records`. Add only missing words. Narrow by member schemas. Use structured header builders
(062) and `Schema.Int` for unbounded received statuses. Exit statuses are separate.

Load shipped ast-grep rules. Hash-pinned method and status copies cover `packages/node/testing`, the only shipped
test exclusion. No tests are exempt and that copy needs no StyleX exception. `http-literal` also checks headers,
media, other status keys and tables and method-field HEAD outside declarations. Native categories already enable
prefer-set-has. Leave duplicate oxlint unloaded. Review chains alongside enforced membership lists.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `http-method-literals-typescript` (SC-12): enforced in phase F2
- ast-grep `http-status-literals-typescript` (SC-12): enforced in phase F2
- ast-grep `membership-lists-typescript` (014): enforced in phase F2
- ast-grep `testing-http-method-literals` (SC-12): enforced in phase F2
- ast-grep `testing-http-status-literals` (SC-12): enforced in phase F2
- ast-grep `hand-written-tag` (TD-20): enforced in phase F2
- ast-grep `raw-literal-schema` (TD-19): enforced in phase F2

<!-- End of the generated block. -->

## A closed set shares one declaration with its comparisons and consumers. {#shared-declaration}

Derived from this contract’s Rules and Local adaptations.
