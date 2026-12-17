---
id: code-boolean-names
kind: package
owner: mechane
governs:
  - "**/*.ts"
  - "packages/browser/**/*.tsx"
---

# Boolean names

### Rules

Start owned boolean bindings, parameters, fields and schema keys with `predicatePrefixes` or `optionPrefixes` in
every case style. Name the actual state or behavior after the prefix. Treat accessors as fields. Review predicates
including inferred, function-typed, Promise, Effect and Result returns against predicate prefixes alone. Preserve
`onX` event handlers.

Map fixed wire, stored and flag names at the boundary, preserving external spelling through serializer or flag
declarations. Decode to prefixed names on first owned read, including generated and copied inputs. Confine path
exceptions to those sources. Keep required interface, framework or language names. Identify the imposing system in
034 suppressions, including schema keys that cannot be renamed.

### Checks

Check annotations, schemas, initializers, comparisons, inferred names and props directly. Does each name express a
state or behavior? Inspect each unreported predicate, prefix, external mapping and suppression reason. Does each
bare attribute actually forward to an element or dependency?

### Local adaptations

Under 010 review replaces naming lint. Protocol `BOOLEAN_PREFIXES` owns wire predicates. The v11 predicate-return
expansion remains staged at 94f2d0f. Leave shipped assets unloaded pending protocol prefix alignment and a shrinking
baseline.

Browser TSX and props entered review November 5, 2026. Allow `show` and `hide` options. Unions such as `number |
false` represent values. Forward `nativeAttributes` for native and Base UI controls under bare names in Props,
Properties and `onX` parameters. Keep state prefixed, mapping data flags at the control. Preserve `CommandShortcut`
library `keyboardModifiers`. Retain `no_bundle` only on Wrangler’s `BuiltBundle`, `run_worker_first` and
`self_grading` only in Wrangler and eval format fields. CLI help and version decode to `isHelpRequested` and
`isVersionRequested`.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `predicatePrefixes` `is`, `has`, `can`, `should`, `was`, `needs`; `optionPrefixes` `include`, `allow`, `skip`, `keep`, `use`, `show`, `hide`; `nativeAttributes` `autoFocus`, `checked`, `defaultChecked`, `defaultOpen`, `disabled`, `hidden`, `inert`, `indeterminate`, `modal`, `multiple`, `open`, `readOnly`, `required`; `keyboardModifiers` `mod`, `ctrl`, `alt`, `shift`, `meta`; `externalProperties` `run_worker_first`, `self_grading`.

<!-- End of the generated block. -->

## A boolean name identifies a predicate or an option. {#predicate-or-option}

Derived from this contract’s Rules and Local adaptations.
