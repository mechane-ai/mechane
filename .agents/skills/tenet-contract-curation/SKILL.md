---
name: tenet-contract-curation
description: Write or revise a Tenet contract, including its scope, clause anchors, sources, and mechanical checks.
license: MIT
---

# Contract curation

Read the nearest contracts and their indexes first. Edit a requirement only when the task authorizes that change.
Use the Tenet version pinned in `mise.toml`.

## Choose the scope

A contract lives in `.contracts/<folder>/CONTRACT.md`. Place it at the nearest common owner of its governed files.
Choose a repository-wide unique id and identify the team or package responsible. Use this layout for a boundary.

```markdown
---
id: request-decoding
kind: boundary
owner: gateway
governs:
  - "src/requests/**"
---

# Request decoding

## The request decoder rejects unknown methods before dispatch. {#unknown-methods}

Derived from the gateway request protocol.
```

Give `governs` at least one positive glob relative to the directory containing `.contracts`. Tenet combines the positive
matches, then subtracts matches for patterns starting with `!`. Check the resulting scope. Inherit shared obligations
and record local choices in the contract.

Bind a package map with `topology: dependencies.json` in its owning contract, relative to that same directory.
Keep the package rows in the map.

Choose the kind that describes the governed behavior.

- `function` covers pure computation. Check declared inputs and outputs, including boundary values.
- `machine` covers state transitions. Exercise time, cancellation, retries, and recovery with controlled inputs.
- `boundary` covers I/O adapters. Verify decoding, serialization, and failure translation.
- `package` covers a shared surface. Check exports, dependencies, and ownership.

## Write clauses

Every second-level heading outside fenced code declares a clause. Write a single checkable sentence and append a
stable anchor such as `{#unknown-methods}`. Start with a lowercase letter or digit and use lowercase letters, digits,
and hyphens. Keep anchors unique within the document and stable across edits and reordering. Use `id#anchor` to
identify a clause. Keep its source line and explain any exception. Use deeper headings for supporting sections.

A rule should distinguish a conforming implementation from a concrete violation. Put the condition for an allowance
in the requirement itself. Retain the evidence or decision behind each rule. Keep generated values with their tool
owner. Preserve local adaptations, shipped assets, and provenance when updating an adopted source.

Before rewording, find a behavior the old text permits and the new text forbids, then try the reverse. For example,
a fresh timeout for each retry permits more total time than one deadline shared by all attempts. Get an owner
decision for a change in meaning.

## Verify

Prefer types and existing checks that distinguish the relevant failure. To bind a trusted command directly to a
clause, use a frontmatter `checks` entry keyed by its anchor, such as `checks: {unknown-methods: ["node", "check.mjs"]}`.
Run the command against a real violation before relying on it. A partial check can find a defect while leaving
other obligations for review.

Run `tenet status --json` and `tenet status <path>` offline to confirm each document is active and browse governed
scopes, then run the repository's offline contract validation (`mise run contracts:check`). Before merging, coding
agents must run `mise exec -- tenet check --base origin/main` locally with `OPENROUTER_API_KEY` (for example via
`nexus tokens exec`), because CI does not run `tenet check` as a PR gate. Use `tenet check --all --json` to review the
complete scope. `tenet check` and `tenet ask` are OpenRouter-only (`OPENROUTER_API_KEY`) and fail fast with exit `3`
when unset, while `tenet status` and `tenet sync` remain fast and offline. Investigate violations and missing evidence
separately. Report unresolved cases without weakening a clause.
