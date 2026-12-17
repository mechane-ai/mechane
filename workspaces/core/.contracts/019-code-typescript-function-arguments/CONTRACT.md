---
id: code-typescript-function-arguments
kind: function
owner: mechane
governs:
  - "**/*.ts"
---

# Owned function inputs

### Rules

Give every owned operation with input one object destructured in its signature, even for a single value. Include
private helpers, methods, constructors, arrows, function members and callbacks owned code defines and invokes. Pass
domain objects inside named fields, as in `computeTotal({ invoice })`. Export argument types only for consumers that
name them. Use discriminated unions to exclude invalid combinations. Preserve required fields and avoid masking
absent inputs or repeating forwarded defaults.

Keep language, runtime, dependency and entry point signatures and unchanged higher-order forwarding signatures.
Never wrap them just for object syntax. Name callback parameters actually read. Release inline listeners through
their signal or registration stop function at scope cleanup. Name the imposing dependency in any 034 suppression.

### Checks

From the factory root, inspect `typescript@2#named-arguments` and `typescript@2#named-options` in an authorized
`tenet check`. Read changed declarations and calls together. Does each owned call name its inputs?
For positional parameters, identify the receiving interface or the native SDK exception in contract 111.
For each argument type a change names, is it the PascalCase name of its function, member, class, function type, or
only forwarding caller, plus any case word and suffix?
Run the type check for the owning package and for affected consumers after a signature change.
For each default a change writes on a field of a field, such as `options.retry.mode ?? 'linear'`, is that field a
domain value's data rather than a nested option?
For each defaulted field a change adds, does no caller pass `null` for it, and does each caller that forwards it
pass it on without repeating its default?

### Local adaptations

This review exceeds Tenet’s multi-input and positional-option checks. Inspect single inputs, destructuring, callback
ownership and lane exceptions separately. Tenet skips overrides, comparators, context-first signatures and binary
primitives. No registry matcher or ceiling check covers them.

Preserve Durable Object constructors, overrides, exported handler methods and library callbacks. Typed consts and
their object arrows use the supplied signature. Owned function types declare one named parameter type. SC-02/03
allow contextual callbacks and passing typed callbacks by name, including object fields and markup. Keep shipped
assets unloaded because their callback rule conflicts. Native SDK and local composition may use ordinary arguments
under 111.

The v11 argument suffix and body-default rules remain outside 94f2d0f adoption. Their conventions use PascalCase
Input, component Props, case-qualified overloads and shared whole-caller input types. They default optional,
non-null fields at destructuring, including nested options, and inject producers for awaited defaults. Domain
fields, direct callbacks and dependency parameters stay distinct.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## An owned operation uses named object arguments where required by its lane. {#object-arguments}

Derived from this contract’s Rules and Local adaptations.
