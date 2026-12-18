---
name: tenet
description: Inspect repository contracts, run Tenet checks, and investigate findings and missing evidence.
license: MIT
---

# Tenet

Read the applicable `.contracts/<folder>/CONTRACT.md` files before editing. Run `mise exec -- tenet` from the
repository root to use the version pinned in `mise.toml`. Keep the repository's own checks and review requirements in force.

## Inspect scope

Run `tenet status --json` to inspect the current tree offline. Read `next` even on exit 0. Check `health.empty_scopes`
and `health.unmatched_includes`. Expect neither in the factory. The public export omits `.context/**` and
`CLAUDE.md`, leaving `context-note-curation` empty. Use `tenet status <path>` for built-in read-only contract browsing
and edit planning. `tenet status` and `tenet sync` remain fast and offline without `OPENROUTER_API_KEY`.

Use `tenet sync --dry-run --json` to preview pack selection and conflicts during an authorized adoption. Review proposed
scopes against the original documents. Resolve blocking conflicts before running `tenet sync`. Migrate local contracts
by hand with the tenet-contract-curation skill.

## Verify changes

Run `mise -C workspaces/core run routes:generate` before a full check. The literal generated role in `tenet.toml`
lets Tenet read the ignored `workspaces/core/packages/browser/console/src/routeTree.gen.ts` from disk for imports
and TypeScript. Regenerate after route changes. Tenet cannot tell whether the file is current.

Run `mise run contracts:check` for offline validation. CI runs offline contract and size checks.

### Sensitive change review

Classify the whole change by its effect. Paid review is required when a change affects authentication,
authorization, credentials, private data access or erasure, persistent data migrations, billing, or
production release and deployment controls. Include changes to the checks that protect those boundaries.
For example, changing an agent grant requires paid review. Moving its status label does not.
Treat a mixed change as sensitive if any part meets these criteria.

For a sensitive change, run `mise exec -- tenet check --base origin/main` locally with
`OPENROUTER_API_KEY` before merging. Start it alongside the affected checks once the diff is ready.
For other changes, review the affected contracts and run the offline checks without a model call.
Investigate confirmed findings. For incomplete assessments, review the missing evidence directly and
report any remaining uncertainty. A model assessment cannot replace required tests or deployment proof.

### Commands and results

`tenet check` and `tenet ask` are OpenRouter-only (`OPENROUTER_API_KEY`), including replay, and fail fast with exit `3`
when `OPENROUTER_API_KEY` is unset. Use `tenet check` for working tree changes against HEAD,
`tenet check --base origin/main` for a branch, or `tenet check --all` for the repository. Add `--fresh` to bypass reuse.
Choose `--json` for a structured report or `--github` for annotations and a job summary. Run only trusted repository
commands.

Run `TENET_BASE=origin/main mise run contracts:ceilings` for offline size checks. Pull requests use the selected
comparison commit or the event's base SHA. Use a checkout with both that history and the repository's own seed.
A standalone publication preview has neither.

Core contract 008's `code-module-file-roles#concept-cohesion` authorizes file and function debt only in
`workspaces/core`. The task compares Tenet's dry-run sizes by subject in the working tree, merge base and seed.
New excess or growth past the smaller historical allowance fails. Keep the pinned seed when reducing debt.

- Exit 0 means Tenet completed the requested checks without violations or gaps.
- Exit 1 means a confirmed violation. The report may also contain gaps.
- Exit 2 means verification is incomplete and there are no confirmed violations.
- Exit 3 means missing `OPENROUTER_API_KEY` for `check` or `ask`, or an invocation, configuration, or operational failure. Read standard error too.
- Exit 130 means the caller cancelled verification.

Review findings against the cited source and clauses. Report missing evidence separately from violations.
Never change a requirement, scope or check to hide a finding. Use `tenet ask` with `OPENROUTER_API_KEY` and
a run, finding, or contract and clause ID to inspect a sealed record or ask a question. Keep `.tenet/` private and out of Git.

Use tenet-contract-curation for contract edits, tenet-code-curation for module design, tenet-architecture-curation
for boundaries and recovery, and tenet-test-curation for retained checks.
