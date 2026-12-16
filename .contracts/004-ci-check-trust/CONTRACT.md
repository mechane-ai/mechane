---
id: ci-check-trust
kind: package
owner: mechane-factory
governs:
  - ".github/**"
---

# CI check trust

Run complete required checks with explicit trust and no inherited cache or credential authority.

### Rules

Run every job on an explicitly declared runner, and do not fall back to a runner with different trust or environment.
Pin third-party CI steps to immutable identifiers, such as full commit hashes or content digests, not tags or branches.
Grant each job only the repository permissions it needs.
Run native checks on their declared operating systems and architectures.

Run the complete check graph for pull requests, default-branch pushes, and manual runs.
Require every required job to succeed; a skipped, canceled, or missing required job is not success.
Make each required aggregate status depend on every required job, so that any failure fails the aggregate.
Propagate step failures instead of masking them with ignored exit codes or continue-on-failure settings.
Do not shorten a required check by omitting targets or reusing earlier results without complete dependency evidence and a full-check fallback.
Do not change shared quotas, runner profiles, or branch protection to make a check pass.
Preserve diagnostics and failure artifacts from failed checks.

Never let concurrency cancel a newer default-branch check, and keep retries and manual runs separate from ordinary supersession.
Give parallel jobs explicit joins, separate outputs, cancellation propagation, and cleanup ownership.
Do not share a mutable build output directory between concurrent jobs.
Clean up only the resources a job created.

Keep production and deployment credentials out of check jobs.
Start publishable checks with fresh execution state, and do not accept or upload remote cache results for them.
Never restore caches or executable results written by another repository or by pull-request jobs into a default-branch check.
Bind any trusted cache or remote execution to this repository's immutable identity and trust subject, verified by the infrastructure owner before it is enabled.
Fail closed when trusted-cache authorization is missing, and never fall back to a weaker cache.
Do not inherit another repository's identity-token subject or permissions.

### Checks

Inspect every workflow's triggers, runners, permissions, pinned step references, and required jobs.
Confirm that a failing, skipped, or canceled required job fails the required aggregate status.
Confirm that pull-request and manual runs cannot write caches or executable results that default-branch runs consume.
Confirm that check jobs receive no production credentials and no cache authority the infrastructure owner has not verified.

### Local adaptations

The Check workflow runs one required job on `ubuntu-24.04` in both repositories. The
[source check selector](../../.config/check-source.sh) compares the checkout with the nearest verified first-parent ancestor of
the push predecessor or pull request's target parent. It considers up to sixteen commits and requires a successful
main push Check from the same repository. This includes all intervening changes when the target parent's check is
still running.

Start Check with 64 commits of history. Recover the full checkout when the comparison or its size seed is missing.
Manual runs and unavailable receipts run the complete static graph and both infrastructure checks. With a checked
base, unknown or removed paths run the complete static graph and select infrastructure checks from that exact diff.
The selected commit caps the ratchet baselines when available.

Full, product and browser pull requests run `mise run contracts:ceilings` once against the selected commit, with the
event's base SHA as fallback. Check both production size clauses against the seed and comparison. Fail closed on
missing coverage, violations or verification errors. Run this independent check alongside installation and
start static checks as soon as the locked install succeeds. Require both verdicts on the same runner.
Keep the Node compile cache local to the job. Standalone publication previews have independent temporary
history, so the ratchet stays separate from `check:static`.

Only a verified diff confined to recognized prose, the deployment shell, Go provider or Terraform inputs can omit
the production size checks. These paths fall outside the pinned size policy. Changes to its policy, seed, tools,
scope or checks require full validation. Keep the applicable guidance, spelling, shell and infrastructure checks.

Recognized prose changes get Git diff validation. In the private factory, Markdown-only edits in the strategy and
conventions workspaces and their context index also validate local guidance links with the pinned Node runtime.
A context page and its index can change together under the guidance checks. Keep diff validation for every
changed page. Mixed guidance and code, missing files and unsafe paths still require the complete static graph.
Factory checks validate guidance when unrelated files move.
Hosted deployment shell edits get pinned ShellCheck, and affected provider and OpenTofu inputs get focused source checks. Recognized product edits get types, formatting, affected rule and
reference checks, native tests, and AST lint (`correctness` and `suspicious` categories; `typeAware: false`, with `tsc` owning strict types) of changed files and importers from the newly generated boundary
graph. A browser-only pull request checks its changed source with the pinned formatter, parser and syntax rules.
The main push runs browser type checking, the boundary graph, owned browser checks without unchanged rule examples,
and affected AST lint before source export. The browser path accepts any change confined to `workspaces/core/packages/browser/**`
(including deleted browser files) and `workspaces/core/tsconfig.browser.json`, while falling back to full static checks
for browser package manifests (`workspaces/core/packages/browser/*/package.json`). Full static checks run single-pass Knip, skip `rules:check`
when no rule, lint, contract, or boundary files changed, and keep `jscpd` as an optional manual task (`duplicates`).
Report the selected work and elapsed time against the [verification budget](../010-verification-budget/CONTRACT.md).
Complete provider qualification runs with its release path, while `@mechane-ai/elements` builds and publishes to npm
from its standalone repository (`mechane-ai/mechane-elements-factory` / `mechane-ai/elements`). The Check workflow
starts no runtime services and uploads no release assets.
It grants read-only contents, Actions, and pull-request access, pins third-party actions, and restores no cache.
On a single squash onto a verified main predecessor, reuse a same-repository PR verdict only when the latest
Check on its head passed on the first attempt. Bind the successful job's Plan step to the PR number and tested
merge commit. Require that commit's exact parents (predecessor and PR head) and the pushed Git tree. Missing,
ambiguous or stale evidence keeps the normal checks. Browser-only changes still need their main checks.
Concurrency cancels only superseded pull-request runs. Manual and push runs use distinct groups.
The owned checks reject unpinned third-party actions, local action paths outside `.github/actions`, and workflows without `permissions`.
Pass the pending public commit directly between jobs without Actions write access. Serialize readers per commit.
Keep the single-core polling job read-only, without checkout, tool installation or release credentials. Bound it
to twelve minutes and check once on scheduled reconciliation. On a separate runner independently validate the
current private and public source, successful workflow identity and attempt before verifying and publishing assets.
Install only the locked qualification dependencies for the public verifier.
The pinned actionlint validator checks every workflow's GitHub Actions syntax and expression contexts, including manual
workflows before dispatch. Run it through `mise run factory:check` in the private source and `mise run repository:check`
in its public export; both belong to `mise run check:static` and the pre-publication source check.
The shared `.github/actions/setup` action owns pinned setup for checks, candidates, and package publication. Its owned
mise bootstrap uses the read-only job token only with GitHub's API and follows an asset redirect without the
token. It verifies immutable release metadata, asset and published checksums, and the binary digest declared in
`.config/mise-release.sh` before executing the binary. The official pinned mise action consumes that verified local
installation; tool versions and package installation still follow the repository lockfiles.
Workflows in `manualWorkflows` run only through `workflow_dispatch`; push, tag, pull-request, release, and scheduled
triggers are forbidden for them. The runtime candidate workflow builds from a main push that changes the runtime
version declaration or an explicit dispatch with the selected full source commit. It verifies that commit before
setup. Checked source publication and promotion run by default in the private repository's main-only publishing
environment. Only the checked private publisher updates public runtime main. It compares the exported build inputs with
the exact public parent and assigns the next patch version for changed inputs. Preserve the parent's version for
identical inputs unless the checked source declares a higher version. Only proven independent source-check commands
may differ in the exported root tool file without a new candidate. Changing setup, static verification, tool pins or
any other runtime input still requires qualification. Exercise this against staged Git trees in the publication tests. Attest the final tree, including the generated
version, and use the same public-parent lease for assignment and push. Retrying an unchanged export retains the
version and tree. Separate candidate construction from canonical complete acceptance with
an explicit job dependency. Retain verified unqualified bytes before acceptance so a failed qualification job can retry
without rebuilding. Transfer their executable modes in a tar archive and select the immutable same-run artifact ID,
archive digest, and artifact-inventory digest from the completed build job. Check the selected source and digests before
acceptance; an expired or missing artifact requires a fresh build.
Name unqualified builds, qualified candidates, and diagnostic artifacts distinctly, with their source and run attempt.
Retain qualified seals and diagnostics for three days and original build archives for seven days without overwriting
previous attempts. The seal records the receipts and the exact same-run build artifact IDs and digests. Verify that
every build archive remains available for the full retention period of the seal. Upload the seal only after complete
acceptance. The workflow cannot publish or deploy. A skipped required job or unqualified artifact is not qualification.
The publisher requires the selected qualification receipt and verifies the reconstructed bytes against its sealed inventory.
An explicit guest selection requires both a runtime release tag and its exact qualification digest before download.
Automatic reuse resolves the latest immutable runtime release and requires an identical generated guest input record.
Download only the current repository's release assets into the job's temporary directory. Pass the selected folder and
digest to the existing canonical builder; its complete qualification and guest-input checks remain authoritative.
An explicit mismatch fails the candidate. Changed inputs under automatic selection build a fresh guest.
Source selection failures name the failed check. A failed Git inspection must reject the candidate rather than count
as a clean checkout; capture Git results before comparing them.
Retain at most 256 KiB from each build or acceptance command log, including failures. Retain at most 256 KiB total from
the existing celld application and environment, database setup, build, and Console log excerpts. Read only those named
log paths, never durable storage, state dumps, or credentials. Preserve command failure through log capture.

The manual guest staging job runs on public main with Actions read and repository contents write. It may attach one
reviewed guest archive to an App-owned draft from an immutable release or a qualified candidate in the same repository.
Bind the selected candidate run and artifact to the draft tag's source commit. Accept the qualified source-and-attempt
artifact name or the earlier exact source-only name, never an unqualified artifact. Verify the qualification, archive
and final asset digests. The job never publishes a release, replaces assets or uses a publisher key.

`@mechane-ai/elements` publication is owned by its standalone repository (`mechane-ai/mechane-elements-factory` and
public mirror `mechane-ai/elements`), not by this repository or `mechane-ai/mechane`. This repository consumes published
`@mechane-ai/elements` versions from npm.

The owned workflow check discovers every workflow and local action under `.github` in either YAML extension. It checks
pins inside composite actions as
well as top-level steps, requires workflow permissions without requiring them on action metadata, and parses events
to enforce `manualWorkflows`. Review the source workflow to confirm it invokes only source checks and shared setup.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `manualWorkflows` `.github/workflows/copy-runtime-guest.yml`.
- owned check `workflows` (F004): enforced

<!-- End of the generated block. -->

## Every workflow job declares its runner. {#job-runner}

Derived from this contract’s Rules and Local adaptations.

## Automatic source checks run with read-only permissions. {#read-only-checks}

Derived from this contract’s Rules and Local adaptations.

## Runtime candidate construction runs only through an explicit workflow dispatch. {#candidate-dispatch}

Derived from this contract’s Rules and Local adaptations.
