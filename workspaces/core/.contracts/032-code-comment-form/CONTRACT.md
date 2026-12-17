---
id: code-comment-form
kind: package
owner: mechane
replaces:
  source-attribution: ["code-comment-attribution#source-attribution"]
governs:
  - "**/*.ts"
---

# Comment form and attribution

### Rules

Apply to maintained production code, tests, scripts and examples. Generated and copied sources follow their own
policies. Track unfinished work externally. Reject task markers in any case or position, disabled code, numbered or
lettered step labels and empty documentation blocks. Use named operations for steps. Allow code fragments in
explanatory sentences, numbered documentation lists and domain marker words with a 034 suppression.

Write whole sentences. Treat adjacent line comments as one. Put a short tagless doc block on one line including
delimiters. Reword if the markers alone overflow. Longer or tagged blocks put delimiters on separate lines.
Type-only annotations and tool directives including suppression reasons keep required syntax. Put file summaries
before imports after mandatory opening lines.

Explain the external constraint, caller dependency or consequence. Never justify behavior with a repository rule
number, name, path, review tool, reviewer or finding, even implicitly or alongside a reason. When removing
attribution, retain any necessary explanation. Behavior may cite an incident, issue or design specification.
Guidance, domain and API contracts are separate. Authoring, discovery, review and checking tools may reference
contracts in implementation, diagnostics and fixtures when necessary for their job.

### Checks

Run `mise -C workspaces/core run lint` and affected package checks from the factory root. Verify mechanical
rejections wherever supported. Search for rule numbers, paths and tool names. Read every change for indirect
attribution, lost reasons, tooling exceptions, disabled statements including block comments, marker suppressions,
summary placement and complete sentences. Check skipped openings for backticked identifiers, annotations, directives
or continuation. Review executable summaries for purpose and invocation.

### Local adaptations

Keep `no-warning-comments` for TODO, FIXME, XXX and HACK and `jsdoc/no-blank-blocks`. Both generated formatter
configs use `lineChars` as print width, with their own ignores. Oxfmt wraps code, JSDoc and Markdown outside
contracts. It leaves capitalization unchanged. `comment-width` checks all comment lines. Retain configured
indentation, consistent object-key quoting, single-line object collapse, case-insensitive package then relative
import groups without a blank line and sorted manifests and scripts.

At 94f2d0f the v11 additions remain staged. Their assets stay unloaded pending scoped replacement of overlapping
checks and declared executable patterns. Those additions cover initial capitals or backticked identifiers, doc
comments directly above declarations and members, plain lines inside functions, prose about inputs, results, yields,
errors and panics without tags or sections except safety, source notices confined to LICENSE and summaries on
executables. Keep existing marker, layout and disabled-code checks.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `lineChars` 120; `formatterIgnores` `packages/worker/server/.output/**`, `**/.swc/**`, `.contracts/**`, `bun.lock`, `packages/node/cli/reference.json`, `lint/wire.json`, `lint/migrations.json`, `lint/baseline/**`; `factoryFormatterIgnores` `.context/**`, `.contracts/**`, `.tenet.lock`, `.agents/skills/tenet/**`, `.agents/skills/tenet-*/**`.
The generated configurations carry `formatter`.
- oxlint `jsdoc/no-blank-blocks` (CD-02): enforced, `"error"`

<!-- End of the generated block. -->

## A maintained comment follows the declared repository comment form. {#comment-form}

Derived from this contract’s Rules and Local adaptations.

## A retained attribution identifies its source. {#source-attribution}

Derived from this contract’s Rules and Local adaptations.
