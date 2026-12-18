---
id: ci-reproducible-checks
kind: package
owner: mechane-factory
governs:
  - "mise.toml"
  - "workspaces/core/mise.toml"
  - ".config/**"
  - ".github/workflows/**"
  - "workspaces/core/**/package.json"
  - "workspaces/core/bunfig.toml"
  - "workspaces/core/bun.lock"
  - "workspaces/core/packages/node/checks/src/selection/**"
  - "workspaces/core/packages/node/distribution/src/candidate/**"
---

# CI reproducible checks

Run the same declared checks locally and in CI with pinned tools and complete inputs.

### Rules

Pin every tool and runtime version that checks use in tracked configuration.
Keep any duplicated version declaration consistent with its single pinned source.
Pin dependencies with committed lockfiles, and use frozen or locked installs both locally and in CI.
Pin images and downloaded tools to fixed versions, and verify them against recorded digests or hashes.

Expose the complete check graph through repository-owned commands, using the same implementations locally and in CI.
Allow changed-input selection during development and static checks before candidate construction.
Run every required runtime guarantee during final acceptance of the selected immutable candidate.
Register every check the repository runs, such as type checking, tests, linting, formatting, documentation validation, workflow validation, and production builds, in that graph.
Give equivalent check commands the same name in every package.
Check repository-owned automation scripts with the same type checking and linting as product code; running a script does not establish its correctness.

Declare each build and test action's actual source, tool, and runtime inputs.
Give each action only the inputs it consumes, and keep production build inputs separate from test-only inputs.
Keep the declared file inventory complete, so that added and moved files invalidate the checks that read them.
Run dependency installs, database migrations, registry reconciliation, image builds, and publication as explicit uncached steps.
Reuse a local fixture check's successful result only when its complete declared inputs and artifact bytes still match.
Caching a result must not hide an installation mutation or repeat an external effect.

Keep credentials, local settings files, and build outputs out of version control, and keep personal cache paths and machine-specific paths out of tracked configuration.
Keep the root check graph runnable from a clean checkout without private setup, live services, or their credentials.

### Checks

From a clean checkout, run the frozen install and the root check command.
Compare the CI workflow's check command with the documented local command.
Review version files and lockfiles for drift from their pinned source.
When moving or changing build inputs, inspect representative forward and reverse dependency edges; passing checks alone do not prove isolation.
A cache hit does not prove the input closure, so confirm that a changed input invalidates the actions that read it.

### Local adaptations

Exercise installed guest crash recovery in the existing command-recovery and file-restoration scenarios against
the built candidate. Give each failure one owning check. A PR proposing recurring coverage elsewhere must identify
the distinct regression that the existing check misses and why that stage can observe it. Use the hosted deploy for
release identity, readiness, linked assets and changed provider behavior. Keep timing investigations and repeated
fault-injection campaigns on demand.

Run commands from the factory root after `.config/bootstrap.sh`. `mise run check:static` checks source without rebuilding
runtime artifacts; `mise run check:fast` selects affected behavior; `mise run check` runs the complete source graph.
Automatic Check selects the source checks described in
[Check trust](../004-ci-check-trust/CONTRACT.md). Full static checks run complete lint and one Knip pass.
Use `mise -C workspaces/core run duplicates` for optional jscpd analysis. The public candidate checks the exact
source in parallel with its build.

[Verification budget](../010-verification-budget/CONTRACT.md) limits the Tenet pull request gate to file and
function sizes. Full, product and browser pull requests run `mise run contracts:ceilings` against the selected
base. Keep this history check separate from offline `contracts:check` validation. Run `contracts:assess` only
with operator authorization for model review.
The provider checks run through their local commands and release qualification; `@mechane-ai/elements` builds and
releases from its standalone repository (`mechane-ai/mechane-elements-factory` / `mechane-ai/elements`). The separate public candidate workflow builds after
the checked publisher assigns a runtime version, or when an operator selects a source commit. Runtime publication
requires the canonical acceptance of the candidate's exact built artifacts.
The root `mise.toml` pins Node, Bun, Go, OpenTofu, celld, Tenet, ev-grep, ShellCheck and actionlint.
`workspaces/core/bun.lock` pins package dependencies, including the TypeScript lint tools, and `mise run setup`
runs `bun install --frozen-lockfile`. The workspace manifest declares the members and trusted install scripts.
`workspaces/core/bunfig.toml` selects isolated installs and the minimum release age. The browser pull request check
uses a frozen install of the root workspace's tools with lifecycle scripts disabled.
`mise.toml` does not repeat package dependency versions.
`.config/bootstrap.sh` verifies the mise binary against the SHA-256 digests it records, and `mise.lock` records every other tool's URL and checksum per platform; `locked = true` in `mise.toml` refuses a tool the lock does not record.
Repository-local `activate_aggressive = true` keeps those pinned executables ahead of inherited system tools in task shells and subprocesses. The public exporter preserves and requires that setting; resolving a pinned binary for a direct `mise exec` call alone does not qualify nested commands.
The pins check of `mise -C workspaces/core run checks` fails when the bootstrap's `mise_version`, the workspace manifest's `packageManager`, the sandbox image's Node release, or the local supervisor's expected celld version differs from `mise.toml`.
`mise run check` runs contract validation, formatting, actionlint, ShellCheck, type checks, `rules:check` with the registry's files and ast-grep examples, oxlint, ast-grep, Knip, and the owned checks with their dependency-cruiser graph and rule examples.
The same graph builds the production Worker, Console assets (consuming published `@mechane-ai/elements` from npm), the compiled CLI, and the sandbox guest. It checks the command reference, runs Go provider checks and OpenTofu validation, then drives that Worker through the retained smoke suite against celld, verified-TLS local Postgres, real containers, and deterministic external-service fixtures. The application and environment hosts load the same Worker artifact with their declared bindings.
Its existing `fingerprint` task checks every role's bundle using the Worker's platform modules and resolution conditions.
Use the [quick checks](../010-verification-budget/CONTRACT.md#latency-budget) and a focused test while editing.
Reserve `mise run check:fast` for integration checks. It runs changed static checks, then selects
affected smoke and infrastructure targets from each target's successful result. Reuse requires the same target
and guarantee declaration, complete source/import/package inventory, fixture/toolchain/configuration inputs, and actual
artifact bytes. Record a result only after that target completes normally; a planned selection is not evidence.
Capture inputs after build prerequisites and require the same identities after execution. Invalidate the target's old
receipt before rerunning; filtered scenario runs cannot populate unfiltered target evidence. A later target failure
does not erase an earlier target's completed result.
Missing artifacts or unknown dependency edges invalidate reuse conservatively. An unrelated handler edit does not require
infrastructure checks. Full `check` still runs every declared target.
`mise -C workspaces/core run fingerprint` retains the minified bundle comparison for a deliberate behavior-preserving
sweep. Fast selection does not bundle every program merely to decide whether anything changed. Type-only changes can
conservatively invalidate their owning target. Added, renamed and deleted inputs participate in identities.
The check needs a local container engine and package, tool and fixture-image downloads. It needs no cloud account, deployment credential or paid model. Publication, installation and cloud qualification remain explicit operator tasks outside the check graph.

Runtime candidate acceptance runs full static checks, infrastructure validation, shipped-format checks and the
required artifact scenarios against exact built bytes. The release profile covers browser and product documentation changes from an
immutable released ancestor with the same guest inputs. Other changes and unknown ancestry also run extended compute scenarios. Full local acceptance and explicit full qualification dispatch run the entire
retained catalog, including browser flows. The qualification binds the coverage profile and executed guarantees to
the selected source, artifact inventory, installation, inputs, and actual reports. Hosted-only guarantees require
their declared provider target. The public workflow runs source checks alongside the build and retains the completed
build independently so failed acceptance jobs can retry against the same selected bytes.
Reuse a loaded guest by its selected OCI manifest and platform. A source replay also compares the current guest
build inputs with the selected build record.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- owned check `pins` (F003): enforced
- owned check `orphans` (F003): enforced in phase A

<!-- End of the generated block. -->

## Tracked configuration pins every tool and runtime that checks use. {#tool-pins}

Derived from this contract’s Rules and Local adaptations.

## A reused result covers the exact target inputs previously checked. {#reuse-inputs}

Derived from this contract’s Rules and Local adaptations.

## Release promotion uses the qualified artifact bytes. {#release-bytes}

Derived from this contract’s Rules and Local adaptations.
