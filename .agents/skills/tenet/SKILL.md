---
name: tenet
description: Inspect repository contracts, run Tenet checks, and investigate findings and missing evidence.
license: MIT
---

# Tenet

Read the applicable `.contracts/<folder>/CONTRACT.md` files before editing. Run `mise exec -- tenet` from the
repository root to use the version pinned in `mise.toml`. Keep the repository's own checks and review requirements in force.

## Inspect scope

Run `tenet status --json` to inspect the current tree. Read `next` even on exit 0. Check `health.empty_scopes`
and `health.unmatched_includes`. Expect neither in the factory. The public export omits `.context/**` and
`CLAUDE.md`, leaving `context-note-curation` empty. Use `tenet status <path>` to plan an edit.

Use `tenet sync --dry-run --json` to preview pack selection and conflicts during an authorized adoption. Review proposed
scopes against the original documents. Resolve blocking conflicts before running `tenet sync`. Migrate local contracts
by hand with the tenet-contract-curation skill.

## Verify changes

Run `mise -C workspaces/core run routes:generate` before a full check. The literal generated role in `tenet.toml`
lets Tenet read the ignored `workspaces/core/packages/browser/console/src/routeTree.gen.ts` from disk for imports
and TypeScript. Regenerate after route changes. Tenet cannot tell whether the file is current.

Run `mise run contracts:check` for offline validation. Get operator authorization before model-assisted review.
Use `tenet check` for working tree changes against HEAD, `tenet check --base origin/main` for a branch or
`tenet check --all` for the repository. Add `--fresh` to bypass reuse. Choose `--json` for a structured report
or `--github` for annotations and a job summary. Run only trusted repository commands.

Run `TENET_BASE=origin/main mise run contracts:ceilings` for offline size checks. Pull requests use the selected
comparison commit or the event's base SHA. Use a checkout with both that history and the repository's own seed.
A standalone publication preview has neither.

Core contract 008's `code-module-file-roles#concept-cohesion` authorizes file and function debt only in
`workspaces/core`. The task compares Tenet's dry-run sizes by subject in the working tree, merge base and seed.
New excess or growth past the smaller historical allowance fails. Keep the pinned seed when reducing debt.

- Exit 0 means Tenet completed the requested checks without violations or gaps.
- Exit 1 means a confirmed violation. The report may also contain gaps.
- Exit 2 means verification is incomplete and there are no confirmed violations.
- Exit 3 means an invocation, configuration, or operational failure. Read standard error too.
- Exit 130 means the caller cancelled verification.

Review findings against the cited source and clauses. Report missing evidence separately from violations.
Never change a requirement, scope or check to hide a finding. For an authorized inquiry, use `tenet ask` with
a run, finding or contract and clause ID. Keep `.tenet/` private and out of Git.

Use tenet-contract-curation for contract edits, tenet-code-curation for module design, tenet-architecture-curation
for boundaries and recovery, and tenet-test-curation for retained checks.
