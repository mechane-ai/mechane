---
id: verification-budget
kind: package
owner: mechane-factory
governs:
  - ".contracts/**"
  - "workspaces/core/.contracts/**"
  - "workspaces/core/packages/*/*/.contracts/**"
  - "workspaces/core/packages/node/rules/**"
  - "workspaces/core/packages/node/checks/**"
  - "workspaces/core/mise.toml"
  - "mise.toml"
  - ".config/check-source.sh"
  - ".github/workflows/check.yml"
---

# Verification budget

Keep inner-loop checks under five seconds, admit only bug or boundary rules, default UI gates to AST and JSDOM, and keep contracts cohesive.

### Rules

Measure each verification tier against its wall-clock budget:

- Local inner loop (`mise run check:ui`, `mise run check:quick`): at most 5 seconds. `mise run check:ui` runs `oxfmt`, incremental browser `tsc`, AST `oxlint`, and `mechane-elements-check` (installed from the npm `@mechane-ai/elements` package) on `packages/browser/console` and `packages/browser/console-views`. It runs zero Playwright or Chromium processes, zero Docker or celld services, and zero full-repo type-aware linting.
- Check targets 25 seconds for diff, guidance, shell or exact-tree reuse, 40 seconds for browser changes and 60 seconds for product or full static checks.
- Heavy runtime and browser-engine qualification (celld, Postgres, containers, Playwright Chromium) belongs only to explicit release or candidate acceptance, never to the inner development loop.

Apply a strict rule admission gate before adding or retaining any automated lint rule:

- Zero cosmetic or micro-style lint rules. `oxfmt` owns code formatting and whitespace; `oxlint` runs only `correctness` and `suspicious` categories with `typeAware: false`, while `tsc --noEmit` owns strict type checking across every lane.
- Every custom `ast-grep`, `dependency-cruiser`, or owned check must name a concrete runtime bug class, security boundary, wire/migration compatibility invariant, or architectural layer violation that neither `tsc` nor `oxlint` (`correctness` + `suspicious`) catches.
- Never add rules that enforce naming cosmetics, comment prose length, blank lines, ternary bans, parameter-count quotas, or style preferences that create multi-round rework loops without catching defects.
- Exclude synthetic Storybook documentation (`**/*.stories.tsx`) from linters and duplicate detectors. Run `mise -C workspaces/core run typecheck:browser` and `mise -C workspaces/core run format:check` for stories.

Follow the UI verification pyramid:

- Static AST grammar (`mechane-elements-check`, provided by the npm `@mechane-ai/elements` package from `mechane-ai/mechane-elements-factory` / `mechane-ai/elements`) and synchronous JSDOM verification (`verifyMechaneDocument`) are the default automated UI gates for both local iteration and CI.
- Playwright and Chromium tests are strictly optional and release-only. Adding or triggering a Playwright check requires documenting why static AST checks and JSDOM verification cannot detect the target regression.
- Browser-only changes (`packages/browser/**`) must not trigger Console runtime smoke targets (`smoke:console`) or backend native test suites in PR CI. `@mechane-ai/elements` itself lives and verifies in `mechane-ai/mechane-elements-factory` / `mechane-ai/elements`.

Maintain contract restraint:

- Keep contracts cohesive and focused on architecture, runtime safety, security, data compatibility, and delivery trust.
- Do not add bulk micro-style contract packs or duplicate rules already owned by the compiler or formatter.

### Checks

Measure `mise run check:ui` and `mise run check:quick` locally and confirm each completes in 5 seconds or less.
Inspect `.oxlintrc.json` and confirm only `correctness` and `suspicious` categories are enabled with `typeAware: false`.
For any proposed custom rule, verify that its description names a concrete runtime bug, security boundary, or layer boundary rather than a style preference.
For any proposed Playwright or Chromium check, verify that the change explains why `mechane-elements-check` and `verifyMechaneDocument` cannot catch the regression.

### Local adaptations

Use one runner for source checks. Summarize selected checks, elapsed seconds and estimated runner minutes.
Keep Tenet, Knip, reference generation and whole-repository dependency analysis out of automatic product and full
checks. Run `mise run check:static` locally to audit these boundaries. Keep local audits out of automatic
setup and release jobs too. This includes commands reached through task dependencies.
Before adding an automatic check, name the escaped defect, explain why existing checks and local verification
miss it, and record the added runtime against the budget. Restoring a local audit to CI requires maintainer
approval and a change to this contract.
Warn on overruns. Source Check runs only pinned gofmt for provider Go edits and the pinned OpenTofu formatter
for configuration edits. Select both formatters when there is no verified baseline. Tooling changes alone
keep static checks without either formatter. Keep Go module downloads, compilation and tests out of source CI.
Run provider tests locally when changing the provider, its dependencies or its toolchain.
Check the changed product paths together in both Git trees. An added or removed ambient declaration or a
failed search needs full checks. Avoid per-file Git and shell processes on large edits.

A runtime pin alone needs spelling and OpenTofu. A mixed product edit keeps types, formatting, lint and
native tests. Unknown inputs require full CI. Run `mise run factory:check` after editing the selector.

The production size ratchet in [core contract 008](../../workspaces/core/.contracts/008-code-module-file-roles/CONTRACT.md)
is an explicit exception to lint admission. It limits new or growing excess while preserving cohesive code and
immutable migrations. Run `TENET_BASE=origin/main mise run contracts:ceilings` locally on production or policy changes.
Keep the historical comparison out of CI and both five-second local loops.

Keep PR checks to source analysis and deterministic tests. A single release job builds and seals artifacts.
Keep runtime services, browser automation, recovery scenarios and infrastructure rehearsals out of that job.
Adding an automatic scenario requires a budget
change approved by the maintainer that names the escaped defect and explains why a smaller check cannot catch it.

See [Verification philosophy](../../.context/design/verification-philosophy.md) for the three-tier verification model and measurement benchmarks.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## The local UI and quick verification tasks stay within the declared latency budget. {#latency-budget}

Derived from this contract’s Rules and Local adaptations.

## Static AST checks and synchronous JSDOM verification form the default automated UI gates. {#ui-gates}

Derived from this contract’s Rules and Local adaptations.

## A custom lint names a bug class or boundary that the default type and lint checks miss. {#lint-admission}

Derived from this contract’s Rules and Local adaptations.
