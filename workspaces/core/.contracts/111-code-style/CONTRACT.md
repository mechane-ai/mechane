---
id: code-style
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# TypeScript runtime lanes

### Rules

Apply the strict standard and these rules to changed lines. Moves alone keep existing findings until swept. End each
check message with its SC identifier.

- SC-01 chooses values by guards, exhaustive dispatch, tables or typed choosers (012).
- SC-02 keeps readable contextual callbacks inline. Name them for meaningful behavior, separate control flow or
  reuse (019, 064).
- SC-03 gives exported operations explicit inputs and results. Use the owned object argument and the receiver’s
  callback signature. Place local functions where captures and lifetime are clear (015, 019).
- SC-04 keeps related operations, declarations and private helpers with one concept. Export for real callers and
  inline trivial forwarding (007, 008).
- SC-05 groups modules by ownership without structural quotas (007).
- SC-06 uses named library entries and direct internal imports. Preserve compiler-required definitions and ban
  namespace imports and exports (003–005, 114).
- SC-07 requires an executable or artifact, runtime dependency, external interface, state owner or reuse by
  independent consumers for a package. Size alone never justifies splitting lifecycle types or creating packages
  (001, 002, 101).
- SC-08 uses bounded named steps and explicit sequencing (007, 010, 041).
- SC-09 carries actionable typed failures with stable dispatch and one foreign wrap (024).
- SC-10 builds paths, queries, keys and parsed strings at their layout owner (062).
- SC-11 names numbers in their units (063).
- SC-12 uses the records package’s HTTP sets and encoded structured headers (014).

State loop termination explicitly. Never nest loops in one function. Outside native accumulation, avoid in-place
updates and loop-filled collections. Bind mapped arrays before `Number.sumAll`, count by filtered length and return
partial progress from named steps. Reassign loop carry only to a named step result. Build arrays via map, flatMap
with Option.toArray or getSomes, then construct Map, Set, Headers or URLSearchParams. A factory’s private top-level
Map or Set may be updated by a sibling closure returned among its operations, never exposed. Keep ordered await or
yield iterations. Use one data-first `Stream.paginate` with bound steps for Effect cursors and named loop steps in
plain code.

### Checks

From `workspaces/core` run `mise run lint`, `mise run checks` and `mise run rules:explain -- SC-02` for findings,
baseline comparison, messages and examples. Review ownership, captures, order, recovery and helper purpose. Trace
each builder and parser to shared segment constants. Check each exception against its declared role.

### Local adaptations

The November 2, 2026 cohesion decision permits existing named callbacks and role files without imposing callback
categories, single-export modules or size-driven splits.

Use `NativeRuntime` in `packages/node/rules/src/file-roles.ts` for exact SC-01/03/08/09/10/11 exceptions. Compose
awaited Promises, typed rejections and owned try/catch/finally cleanup. Keep SDK or database optional and nullable
values, discriminants, opaque IDs, numeric units and Dates. Use SDK clocks for durable phases and current wall-clock
authority for transient provider dispatch. Optional chaining and defaults require declared absence. Never conceal a
failed read.

Allow SDK callbacks and native factories contextual signatures, ordinary arguments, nested schemas and values. Keep
one authoritative type without artificial adapters or branded mirrors. Effect Schema owns the domain protocol.
Native presentation uses declared Zod. Allow bounded local loop accumulation with clear ordering and termination.
Keep independent steps named. Single-use data keys, digest inputs and repository slugs may be inline. Shared layouts
and network and filesystem paths retain builders.

`NativePresentation` shares only schema, optional-value, callback, nested construction, error and bounded
accumulation forms. No browser Node APIs, wall clocks or opaque authority IDs.

Maintain strict types, meaningful names, immutable inputs, private state, authorization, SQL ownership, migration
locks, boundary validation and safe errors. Observe every async failure. No mutable globals, unchecked any, unsafe
casts, swallowed failures or duplicate schemas.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `untyped-failure` (SC-09): enforced in phase F2
- ast-grep `http-literal` (SC-12): enforced in phase F2

<!-- End of the generated block. -->

## A TypeScript module follows the style contract of its runtime lane. {#lane-style}

Derived from this contract’s Rules and Local adaptations.
