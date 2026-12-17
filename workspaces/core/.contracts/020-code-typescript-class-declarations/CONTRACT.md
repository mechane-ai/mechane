---
id: code-typescript-class-declarations
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Class boundaries

### Rules

Use classes only for required platform, library and error boundaries. Extend only the required base. No owned
inheritance, abstract classes, visibility keywords or parameter properties. Use readonly private `#` fields,
including owned mutable collections. Keep required base field names with `override readonly`. Override inherited
methods explicitly. Other methods must read `this`.

Use factories returning named closures for stateful services, clients and stores. Hide dependencies and handles.
Plain value records need no factory. Require `erasableSyntaxOnly` and `noImplicitOverride` in every package.
Suppress only under 034.

### Checks

Run the repository's lint from the repository root and each package's type check from its package root.
Does a change remove `erasableSyntaxOnly` or `noImplicitOverride` from a compiler configuration, or a class rule
from the lint configuration?
For each class a change adds, which runtime or library instantiates or requires it?
For each factory a change adds, does its result hold only named functions, with the storage handle and other
dependencies left in the closure?
For each suppression of these rules, does its reason name the runtime or library that requires the exception?

### Local adaptations

The application permits the platform's `DurableObject` and `WorkerEntrypoint` base classes for its bound actors and
egress entrypoint. Tagged Effect errors and the native boundary errors in contract 024 remain permitted. The Pi model
provider uses its supported factory interfaces; no model serialization class or class-based domain service is needed.

Record schemas remain values. Keep strict compiler checks, including `erasableSyntaxOnly` and `noImplicitOverride`.
Effect service containers remain outside this product's dialect; dependencies travel through explicit inputs.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `class-methods-use-this` (020): enforced, `"error"`
- oxlint's restricted members (EF-13): enforced in phase A: `Effect.provide`, `Effect.provideContext`, `Effect.provideService`, `Effect.provideServiceEffect`, `Effect.service`, `Effect.serviceOption`, `Context` of `effect`, `Layer` of `effect`, `LayerMap` of `effect`, `ManagedRuntime` of `effect`
- ast-grep `owned-class` (020): enforced

<!-- End of the generated block. -->

## A class declaration exists where a runtime, library, error, or schema boundary requires it. {#class-boundaries}

Derived from this contract’s Rules and Local adaptations.
