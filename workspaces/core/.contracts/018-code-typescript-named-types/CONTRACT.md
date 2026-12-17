---
id: code-typescript-named-types
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Named object types

### Rules

Use named `type` aliases for every object shape including nested, empty and generic shapes, tests, scripts and
authored declarations. No inline object types. Allow operators and utilities on named types, value inference and
schema-derived aliases. A whole intersection alias may add one object literal to named types. Replace inheritance
with intersections, alias a sole base directly and drop record extensions solely for assignability. Classes can
implement aliases.

Reserve interfaces for merging dependency or global declarations. Extend owned types at their declaration. Before
autofix, suppress only genuine augmentations under 034 naming the dependency and type. Exclude generated and copied
third-party files only by declared pattern.

### Checks

Run the repository's lint from the repository root, and confirm that it rejects an `interface` declaration and
accepts a `type` alias.
From the package directory, run the package's type check after renaming, extracting, or converting types.
Search the change for `{` in type positions: parameter annotations, return types, property types, type arguments,
unions, and intersections.
Is each object type literal the search finds an allowed operator, utility, or inferred form, or the one literal of
an alias's intersection?
For each suppression of this rule a change adds, does the interface sit inside `declare module` or `declare global`
and merge into a type that the named dependency declares?
For each path pattern a change adds to exempt files from these rules, does it match only generated files or copied
third-party source?

### Local adaptations

Review inline literals manually. Use generic arrays, property signatures, `Record` indices, separate top-level
`import type`, merged same-kind imports and formatter order. No namespaces except required declaration augmentation.
Keep single suppressions for CLI and Worker `ImportMeta` and sandbox provider `Cloudflare.GlobalProps`. The registry
already enforces type aliases at error severity. Leave the duplicate shipped file unloaded.

Native SDK callbacks and factories may infer contextual types (111). Derive native models from their single schema.
Never duplicate exported domain models.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `typescript/consistent-type-definitions` (TD-05): enforced in phase D, `["error","type"]`
- oxlint `typescript/array-type` (TD-05): enforced in phase A, `["error",{"default":"generic","readonly":"generic"}]`
- oxlint `typescript/consistent-indexed-object-style` (TD-05): enforced in phase D, `["error","record"]`
- oxlint `typescript/consistent-type-imports` (TD-05): enforced in phase D, `["error",{"prefer":"type-imports","fixStyle":"separate-type-imports"}]`
- oxlint `import/consistent-type-specifier-style` (TD-05): enforced in phase A, `["error","prefer-top-level"]`
- oxlint `import/no-duplicates` (TD-05): enforced in phase D, `"error"`
- oxlint `typescript/method-signature-style` (TD-05): enforced in phase A, `["error","property"]`
- oxlint `typescript/no-namespace` (TD-05): enforced in phase A, `["error",{"allowDeclarations":true}]`

<!-- End of the generated block. -->

## A reusable object shape has a named type. {#named-shapes}

Derived from this contract’s Rules and Local adaptations.
