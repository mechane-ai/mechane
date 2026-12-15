---
name: tenet
description: Inspect repository contracts, run Tenet checks, and investigate findings and missing evidence.
license: MIT
---

# Tenet

Read the applicable `.contracts/<folder>/CONTRACT.md` files before editing. Run `mise exec -- tenet` from the
repository root to use pinned Tenet 1.3.1. Keep the repository's own checks and review requirements in force.

## Inspect scope

Run `tenet status --strict --json` to check the current tree. Missing adoption, legacy policy or an empty contract
scope returns exit 1. Check `repository.health.unmatched_includes` even on success. Expect none in the factory.
The public export omits `.context/**` and `CLAUDE.md`, leaving `context-note-curation` empty. Use
`tenet status <path>` for a file. The last saved run can describe an earlier snapshot.

Use `tenet sync --dry-run --json` to preview pack selection and conflicts during an authorized adoption. Review proposed
scopes against the original documents. Resolve blocking conflicts before running `tenet sync`. Migrate local contracts
by hand with the tenet-contract-curation skill.

## Verify changes

Run `mise -C workspaces/core run routes:generate` before a full check. The literal generated role in `tenet.toml`
lets Tenet read the ignored `workspaces/core/packages/browser/console/src/routeTree.gen.ts` from disk for imports
and TypeScript. Regenerate after route changes. Tenet cannot tell whether the file is current.

Run `tenet check --mechanical --json` for changes or `tenet check --all --mechanical --json` for the whole repository.
Use `--mechanical` for offline checks. Semantic review requires separate authorization. Run only trusted repository
commands.

Use `--clause universal@1#file-ceiling` to focus a check. Repeat the flag or separate clause IDs with commas.
For virtual edits, pass `--overlay @edits.json` with a JSON array of `{path, text}` objects. Set `text` to `null` to
delete a file. Status tracks `last_overlay_run` separately from the on-disk run.

Run `TENET_BASE=origin/main mise run contracts:ceilings` to check production sizes without native tools. Pull
requests use the selected comparison commit or the event's base SHA. Use a checkout with both that history
and the repository's own seed. A standalone publication preview has neither.

Core contract 008's `code-module-file-roles#concept-cohesion` authorizes file and function debt only in
`workspaces/core`. Read `ratchet_debt` advisories as existing excess. New excess or growth past the smaller of
the seed and base allowances fails. Keep the pinned seed when reducing debt.

Read `native` for planned, launched, reused and failed targets. Use `tenet status <path> --json` to check
`guide.generated`.

- Exit 0 means Tenet completed the requested checks without violations or gaps.
- Exit 1 means a confirmed violation. The report may also contain gaps.
- Exit 2 means verification is incomplete and there are no confirmed violations.
- Exit 3 means an invocation, configuration, or operational failure. Read standard error too.
- Exit 130 means the caller cancelled verification.

Read `causes` for shared gaps and `advisories` for scope issues. Check observations against the cited source and clauses.
Report unresolved gaps separately from violations. Never change a requirement, scope, or check to hide a finding.

Use `tenet status --run <id> --json` to revisit a saved run. For an authorized inquiry, `tenet ask` accepts a run,
finding, or contract and clause id. See `tenet --help` for the supported targets.

Use tenet-contract-curation for contract edits, tenet-code-curation for module design, tenet-architecture-curation
for boundaries and recovery, and tenet-test-curation for retained checks.
