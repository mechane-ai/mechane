---
id: code-comment-content
kind: package
owner: mechane
governs:
  - "**/*.ts"
  - "**/*.tsx"
---

# Comment content

### Rules

In maintained source, scripts and tests explain only reasons, constraints, invariants or consequences hidden by the
code. Document caller reliance beyond declaration names. Never narrate statements or changes. Keep history in
commits and release notes. Explain older formats, revisions and provider behavior still handled. Incidents may
justify current behavior. Apply 032 to form, disabled code and attribution.

Name the declaring type, schema or closed set instead of restating its shape. Explain absence on documented fields,
distinguishing omission from null. Framework-published help is interface text.

### Checks

Review each edit for information callers need, unnecessary history or duplicated shapes. Does it explain every form
of absence? From the factory root run `mise -C workspaces/core run checks` and review public interface coverage.

### Local adaptations

Command and global flag summaries in `packages/node/commands/src` feed help and reference. Align `publicEntrypoints`
with supported client and protocol roots including presentation. In review follow named re-exports and direct
declarations. Value docs cover matching types and function docs cover Input. Check authored optional,
nullable and Option fields in public record types and schemas. Allow no baselines. Judge meaning directly.

Internal wiring and private runtime, server, store, test and build exports need no blanket docs. Avoid copying SDK
docs. `componentFiles` uses typed props, names and colocated guidance across browser JSX and generic UI support,
props, styles and tokens in TS and TSX. Explain hidden composition, absence, ownership, side effects, recovery,
cancellation and guarantees without per-prop boilerplate. Apply `docSentences` and `docSentenceWords` manually
and reject name repetition everywhere. Keep ownership, entry, dependency and width checks independent.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `docSentences` 3; `docSentenceWords` 30; `publicEntrypoints` `packages/node/eval/src/index.ts`, `packages/shared/client/src/index.ts`, `packages/shared/client/src/presentation/index.ts`, `packages/shared/protocol/src/index.ts`, `packages/shared/presentation/src/index.ts`, `packages/shared/releases/src/index.ts`, `packages/shared/managed-protocol/src/index.ts`; `componentFiles` `packages/browser/**/*.tsx`.

<!-- End of the generated block. -->

## A retained comment explains a decision, constraint, or convention a reader needs. {#comment-purpose}

Derived from this contract’s Rules and Local adaptations.
