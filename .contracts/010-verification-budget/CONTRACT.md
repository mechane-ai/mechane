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
- Check targets 25 seconds for diff, guidance, shell or exact-tree reuse, 40 seconds for browser changes and 60 seconds for product or full static checks. Measure clean provider compilations separately.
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

Use one runner for source checks. Summarize selected checks, history recovery, elapsed seconds and estimated runner minutes.
Warn on overruns. Record clean provider compilations separately so that they cannot hide a slower static path.
The selector tests in `.config/check-guidance.test.mts` exercise real Git changes in the factory. A matching
Tenet-only pin and lock update keeps static checks without compiling the provider. Go and OpenTofu inputs each
select their own check. Plain core check, lint or smoke task edits keep full static verification and can skip
both infrastructure checks when their inputs are identical. Unknown tool configuration, missing evidence or
bootstrap changes require both. Keep search tools out of the Check bootstrap unless a check consumes them.
Check the changed product paths together in both Git trees. An added or removed ambient declaration or a
failed search needs full checks. Avoid per-file Git and shell processes on large edits.

A verified runtime pin needs only the spelling check and OpenTofu. A changed production file alongside that pin
restores the size ratchet. Keep direct native TypeScript tests in the product scope only while `check:source`
executes their exact paths. A test beside a product edit must keep native execution, affected lint, strict types
and size checks. Nested or ambient tests, deleted non-browser files, policy changes and missing verification
evidence select full checks. Run `mise run factory:check` after changing the selector or the input boundary.

The production size ratchet in [core contract 008](../../workspaces/core/.contracts/008-code-module-file-roles/CONTRACT.md)
is an explicit exception to lint admission. It limits new or growing excess while preserving cohesive code and
immutable migrations. Run only Tenet's two ceiling clauses within the pull request budget. They launch no native
tools and stay outside both five-second local loops. This decision authorizes no other style or extraction quotas.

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
