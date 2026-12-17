---
id: code-module-structure-and-control-flow
kind: package
owner: mechane
replaces:
  folder-cohesion: ["code-folder-size#folder-cohesion"]
governs:
  - "**/*.ts"
---

# Module and folder cohesion

### Rules

Declare source roots per member. Name each module and folder for one behavior or resource. Split when navigation or
a change needs less context, keeping invariants together. Preserve generated files and tool-required paths. No
placeholders, catch-alls or packages and folders created solely for size, depth or file count. Domain-free utilities
(037) and test support (050) keep one function or helper/fixture per file.

Keep domain helpers private until shared. Extract only for an independent operation, real concept or actual
duplication. Pass inputs and return results explicitly. Only an object or closure’s own operations may change its
private state. Bind intermediates when nesting hides order (064). Use maintained libraries and their types for
parsing, validation and provider integration.

Name files, functions, types, bindings and persisted or wire values for their concepts. Reserve role names for
matching contents. Keep generic external or released vocabulary only in the reading or writing mapping, serializer
rename or enum value. Name owned members precisely.

### Checks

Trace a changed call before and after through ownership, inputs, effects, errors and results. Does the caller need
more context? Justify each helper and module, especially forwarding and single-caller helpers. Search for
catch-alls, generic names and leaked external vocabulary. Review verbs, predicates and each new or moved folder’s
concept and navigation on a representative change. Confirm lane, import and store boundaries. Run `mise run
check:static` from the factory root for formatting, lint and types. Review readability separately.

### Local adaptations

The November 2, 2026 cohesion adoption replaces structural quotas. Keep existing special-purpose files. Caller
counts alone never force moves. Binding a store client or preserving an access type can justify a helper.

Review `deniedIdentifiers`, glossary and banned words. Map external keys through `renamedWireStruct`,
`PAGE_RENAMES`, member values, store SQL or outbound payloads at their boundary. The v11 verb list and shipped
naming rules remain deferred at 94f2d0f pending runtime-name handling and a shrinking baseline. Review action verbs,
predicate prefixes, `on` and `use` across naming styles. Preserve uppercase names, constructors, `main`, value
accessors, fixtures, behavior-named tests and required interface names. Identify the imposing system in any 034
suppression.

Use Effect Schema and Effect failure, resource and concurrency primitives subject to 111. Follow 019 for named
inputs and receiving callback signatures. Tenet’s named-arguments check covers multiple inputs only. Under 010,
review truthiness and type-decided conditions manually. Typed nursery examples exercise
`typescript/no-unnecessary-condition`. Classes precede reads. Private helpers may follow exports. Require capitals
after `new` without requiring `new` for capitalized calls such as `Schema.Struct` (029 `externalNames`).

Keep scoped bitwise exceptions for smoke permission and guest UTF-8 masks. SC-03 permits typed callbacks by name
with explicit parameters, so `unicorn/no-array-callback-reference` stays off. Respect TD-01. Review indirect
recursion alongside direct `loop-recursion` detection. Read the Effect clock once with `DateTime.nowUnsafe()` and
pass it down (EF-17). Review date construction. Browser interaction deadlines may use native time without Effect.
Supply displayed times explicitly (072) and preserve backend clock ownership.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `deniedIdentifiers` `common`, `data`, `endpoint`, `handler`, `helpers`, `info`, `item`, `manager`, `misc`, `script`; `functionParameters` 3.
- ast-grep `native-owned-name` (NM-06): enforced
- oxlint `typescript/strict-boolean-expressions` (TD-08): enforced in phase A, `["error",{"allowString":false,"allowNumber":false,"allowNullableObject":false,"allowNullableBoolean":false,"allowNullableString":false,"allowNullableNumber":false,"allowNullableEnum":false,"allowAny":false}]`
- oxlint `typescript/no-unnecessary-condition` (TD-08): enforced in phase D, `["error",{"allowConstantLoopConditions":"only-allowed-literals"}]`
- ast-grep `loop-recursion` (EF-18): enforced in phase F3
- oxlint `no-use-before-define` (ST-29): enforced in phase A, `["error",{"functions":false,"classes":true,"variables":false,"typedefs":false,"ignoreTypeReferences":true}]`
- oxlint `new-cap` (007): enforced in phase D, `["error",{"capIsNew":false}]`
- oxlint `no-bitwise` (007): enforced in phase D, `"error"`
- oxlint's restricted members (EF-17): enforced in phase F5: `Date.now`, `DateTime.now`, `Clock` of `effect`

<!-- End of the generated block. -->

## Each module owns one understandable responsibility. {#module-responsibility}

Derived from this contract’s Rules and Local adaptations.

## Source folders group modules by their behavior or resource. {#folder-cohesion}

Derived from this contract’s Rules and Local adaptations.
