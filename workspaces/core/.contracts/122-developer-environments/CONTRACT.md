---
id: developer-environments
kind: boundary
owner: mechane
governs:
  - "packages/shared/sandbox-wire/src/{constants,certificate-environment,environment-state,installed-drain,managed-work,restore,schemas}.ts"
  - "packages/node/guest/image/{Dockerfile,mechane,*.sh}"
  - "packages/node/guest/src/{executions,archives,bootstrap,managed-work,workspace}/**"
  - "packages/node/guest/src/{certificate-environment,load-guest-settings,schemas}.ts"
  - "packages/node/stack/**"
  - "packages/worker/server/src/sandboxes/{installed-drain,owners}.ts"
  - "packages/worker/managed-store/src/store/managed/installed-drain.ts"
  - "packages/node/testing/src/fixtures/command-gate.ts"
  - "packages/worker/sandbox/src/{checkpoints,executions,maintenance,providers,egress,workspace}/**"
  - "packages/worker/sandbox/src/{constants,sandbox-object}.ts"
  - "packages/worker/sandbox/src/service/managed*.ts"
  - "packages/worker/sandbox-store/src/{maintenance,workspaces}/**"
  - "infrastructure/modules/cloudflare/**"
  - "docs/agent-environments.md"
---

# Developer environments

Keep developer tools reproducible, files durable, and execution recovery independent of application-specific workflows.

### Rules

Keep the generic developer image in `node/guest/image`. Pin downloaded tools and verify architecture-specific checksums
before installing them. Use repository-owned setup for revision-specific dependencies. Company endpoints and agent
instructions belong to installation configuration, never the generic image or runtime.
Provide an unprivileged single-user Nix store outside the durable home for repository-owned flake toolchains. Keep its
package payloads disposable; do not install a privileged daemon or persist rebuildable closures with agent files.
Build the installed mechane CLI from the same source as a portable Node artifact in that image, or reuse a previously
qualified image whose recorded guest inputs match those generated from the current source under contract 112.

Bind each installed session's workspace ledger to its workspace, environment, and session IDs. Use that ledger for
worker launch, process and evidence receipts, and file recovery. Fence launch, renewal and release by the allocation
generation. Reuse that generation and its original work claim across startup retries. Hold the installation and workspace
capacity until physical absence is confirmed and the release is acknowledged for that generation. A delayed release
cannot free a successor allocation. Quiesce the worker and its writers before committing the final archive. A retired
session refuses delayed launches.

When an idle installed worker disappears, settle its lost lease and reconcile the recorded effects. Historical status
and receipt reads leave the session idle. Allocate a replacement only when a tool needs execution after reconciliation.

Deleting an installed session removes its home generations and native evidence across every object-storage page.
Retain the retirement fence and file receipts through interrupted batches. Confirm deletion only after the machine
has stopped, both owned prefixes are empty, and the session ledger has been cleared. An unfinished batch reports
pending and a provider failure remains an error. Exercise a retried deletion larger than one batch and check a
neighboring session’s files and evidence survive.

Permit a workspace owner to retry a failed final archive on the original quiet guest while its allocation is releasing.
Match the allocation generation, machine, failed archive generation, and last committed head. The file retry preserves
the capacity reservation until the normal release observes the saved archive and confirms the machine stopped.

Place the installed worker's `/workspace` inside its checkpointed home. Keep source, Git metadata, notes and progress
in that home. Keep mounted memory resources and internal model context under their respective owners. Preserve unknown
files, including ignored files. Report a checkpoint failure while retaining the previous committed generation.
Use portable home archives for installed sessions. A whole-container image would also preserve memory mounts and scratch
files after access changes. External workers own their environment files.

Declare machine-local package caches and reinstallable tool versions through the guest's ordinary tool environment.
Keep source, lockfiles, configuration, Git metadata, and unknown files in the durable home. On fresh startup and
portable restore, link a missing `.cache` entry in the container home to machine-local cache storage. Preserve existing
directories, files and links. Failure to prepare this optional cache must leave the guest and restored source usable.
A fresh machine may rebuild only declared scratch locations. Existing home files remain data until an explicit
recovery operation moves them.

Treat native container snapshots as disposable acceleration, never workspace authority. Capture only the frozen final
drain after its portable generation and manifest commit. Bind a cache to that complete checkpoint, qualified image,
instance size, tool configuration and network/trust configuration. Bound the foreground capture wait; a cache failure cannot
invalidate committed portable files or prevent retirement. Keep observing a started capture after that wait expires, so a
late successful snapshot remains reusable and a late rejection has a bounded diagnostic. Save its result atomically only
while its machine and configuration remain selected and no newer capture has been saved. A delayed timeout observation
cannot replace a completed capture outcome. Expired, absent or incompatible caches use portable restore. A restored
cache must match the live machine and committed manifest before readiness; recheck generation, drain and original
deadline after asynchronous reads. Never turn a blocked cache admission into archive activation. Native snapshots
restore files, not process memory or a previous command identity. Keep local celld on this same compute API and qualify
the native snapshot boundary separately against Cloudflare.

Remove the redundant combined archive after every split part is complete. Preserve those immutable parts until their
generation is released. Reuse a managed tool archive only after its bytes match the installation's pinned checksum;
repeat extraction and executable version checks. Keep that disposable cache outside the durable home. Missing or changed
cache bytes use ordinary verified download, and cache publication failure cannot fail an already verified tool.
Mark each guest scratch directory with its home and process identity. Before preparing a fresh guest, remove only marked
scratch for that home whose process is absent or whose PID belongs to the new guest. Preserve current scratch, live
owners, unmarked directories and committed home files. Bound cleanup within the original startup budget; it cannot
resume a frozen writer. Old unmarked native snapshots become incompatible when the qualified guest image changes.

Keep the expanded and compressed checkpoint bounds in the shared sandbox wire constants used by the guest and Worker.
Qualify a capacity change against streaming memory, home plus archive staging disk, part counts, and existing operation
deadlines on the selected machine tier. Scratch outside the home still consumes that machine's disk. Preserve unsaved
files before replacing a guest with older compiled limits; deploying a new Worker does not change that guest's bounds.

Advance checkpoint uploads and restoration copies in bounded parallel batches with declared limits for each operation.
Bound buffered bytes by those limits. Give each batch one captured generation, writer machine, and starting durable
cursor. Settle every started part before reporting a transfer failure, releasing
the writer, or changing the cursor. Recheck that exact captured identity and cursor before advancing the whole batch,
and advance only when every part succeeded. Keep the persisted part format, per-part validation, and interruption
reconciliation through immutable stored parts.
Reload the current transfer after each settled batch; stop when its identity changes, progress stalls, or an operation fails.
Bound both parts per call and the time allowed to start another batch. An in-flight transfer retains its existing timeout.
Create archive parts and the complete generation manifest immutably. Publish the manifest only after all parts exist,
then fence and atomically commit its digest and the head. A delayed upload cannot revive a canceled
generation. Verify a referenced manifest before restoring its files. Preserve older committed inline metadata as
historical data; do not fabricate a manifest commitment for it.
Commit the complete generation, or activate a fully verified restoration, after the last
part without requiring another polling round. A batch boundary never establishes completion by itself.

Persist terminal command outcomes independently of file checkpoint uploads. Automatic checkpoints coalesce work under
one in-flight capture and upload owner; repeated command completion cannot create overlapping generations. Yield to
foreground work before an automatic capture. Release its writer fence after the immutable archive is complete so a
remote upload does not block the next command. Required barriers and final drains still wait for fresh committed files.

An active deletion intent fences new work and commits for an optional automatic checkpoint. Keep its generation and
lease attached until machine retirement begins, so canceling before retirement can resume the original capture or upload.
Settle started transfers before retiring the machine and journaling the superseded generation for cleanup. Preserve
required checkpoint and recovery fences, and retain the committed head until the explicit deletion advances.

Expose the last committed file head separately from capture, upload, and failure status. A background save failure
cannot rewrite a terminal exit code or claim a saved generation. Retain live files and the previous head for recovery.
Keep an interrupted automatic capture’s generation and lease until release is acknowledged or the provider confirms
its machine is gone. Resume release in the background even when no foreground command arrives.
Automatic checkpoint cadence is not a recovery-point guarantee. Unsaved writes can be lost with their physical machine.
Give explicit same-guest recovery its own bounded deadline so a large archive can finish transferring. Use the original
operation start for expiry, part retries, and publication. Preserve the ordinary checkpoint, restore, and part request
budgets.
An activity sequence records admitted work, not every write from a running process. Its equality with the captured
sequence cannot establish that all live files are saved. Inspection never marks new activity merely to report status.

Keep short command excerpts distinct from saved output. Foreground Bash retains at most 4 MiB of redacted output and
keeps the newest 64 owned output logs in the durable home. Report exact omitted prefixes and the saved path after a
successful write. Redact injected credentials before writing a log. Log failure cannot rewrite the observed command
outcome or repeat it. Only owned capture files expire; user artifacts and execution receipts remain separate.

Keep guest command duration distinct from time spent saving or restoring files. Performance evidence names archive
bytes, transferred bytes, part count, and the measured boundary. Qualify representative fixed workloads; a faster shell
receipt does not establish faster persistence or a stronger saved-file guarantee.

Supply additional HTTPS hosts through validated installation settings. Preserve authority validation, the private-network
boundary, and TLS verification. The gateway injects no credential and follows no redirect. Each redirect destination
must pass its own admission.

Supply additional certificate-authority trust as bounded public PEM through trusted guest startup composition. Validate
it before readiness and combine it with public roots and a gateway CA injected after startup. Keep generated trust files
in machine scratch. Preserve TLS verification; certificate trust cannot come from model tool arguments or a per-stack
certificate baked into the generic image.
Project the same authorities into Nix and Java as the PEM consumers. Refresh both formats when the gateway authority
arrives, retain public roots, and preserve other authorized JVM options. Bound trust-store generation and reuse it
while its authorities remain unchanged.
Supply Bazel's server JVM trust through the image's system rc import of an atomically published managed startup rc.
Publish it only after its immutable trust store is complete, and change the startup trust-store path when authorities
change so a running Bazel server refreshes its trust. Keep the rc and stores outside the durable home. Process fixtures
write only their private scratch; they never change the host's system Bazel configuration. The container guest must
start with an empty mounted `/run`, including when it installs additional tools before the first command.

Route local guest API calls and registered fixture requests through one retained, CA-verified HTTPS gateway. Configure
native host-service access for only that gateway port before starting the environment host. Application code and guest
startup arguments cannot broaden that declaration. Register fixture handlers under server-chosen opaque paths; never
proxy an arbitrary guest-supplied host URL. Keep the gateway and guest alive across application reloads. Explicit
environment source apply drains and replaces its affected owner with current compiled code; same-byte restart remains
a distinct recovery operation. Preserve files and refuse unsafe apply rather than silently serving an old build as new.

Hold new installed launches during persistent local shutdown and environment source apply. Keep the active worker's
tools, lease renewal, and release reachable until its work finishes. Drain every installed allocation through ordinary
generation-fenced release before retiring the host. If a final checkpoint fails, retain the host and record the session,
allocation generation, and file failure in the local ownership report so the operator can repair that same guest.

Stop the environment owner and revoke its grant before releasing the gateway port. Reconcile retained ownership after
unclean exit before port reuse. Require native Linux bridge reachability and default-denial evidence. Record the actual
macOS Docker backend and its host-forwarding limits; local checks do not establish equivalent Linux or hosted isolation.

Fail ephemeral checks promptly when startup or cleanup fails. Report both startup and cleanup failures and retain
ownership records; reserve repair-and-interrupt waiting for persistent interactive development.

Inspect persisted local storage without changing its privacy assertions. Acquire, read and release one SQLite family
before acquiring another, with bounded native lock waiting. Hold the read transaction through enumeration and the
raw database and observed WAL reads. Read raw main-file bytes in a separate process because a descriptor close in
the reader process releases same-file POSIX locks from overlapping inspections. Keep partial file bytes out of read
errors. Exclude only identified native SHM coordination files. Inspect user files with similar names. Missing durable
files and locks that exceed the bound remain failures. A raw scan is not one global storage snapshot.

Observe an existing execution without resubmitting its command or requiring a serialized credential. Preserve execution
identity across transport retries. A missing receipt after a lost machine remains uncertain; never automatically rerun
an arbitrary command to reconstruct its output.

Refuse a never-dispatched command as unavailable when a durable workspace recovery fence requires repair. Apply this
to new claims and pending retries so waiting commands cannot block their own recovery checkpoint. Preserve dispatched
uncertainty and terminal receipts; ordinary startup and capacity waits remain distinct from required file recovery.
When an idle shutdown fails to save, new work may resume on the same healthy guest after it releases the failed
generation. Recheck ownership after release. Preserve the unsaved files, last committed head and failed stop receipt.
Keep explicit stops, lost guests and active repairs fenced.

Pending-only command cancellation atomically refuses a never-dispatched claim and returns its authoritative receipt.
It cannot stop a machine or change a dispatched, uncertain or terminal execution, including when dispatch wins the race.

Ordinary guest loss starts a fresh guest on demand from the last committed generation or an empty home.
Repair of a retained file recovery failure requires an explicit operation UUID and exact expected
machine, recovery generation and committed head. Require positive provider absence before replacing the machine or
releasing its reservation. Failed health, a null stored pointer and inspection errors do not prove absence. Recheck
the intent after awaited provider observations. Preserve terminal uncertainty without replaying commands, and refuse
work that can still dispatch or conflict. Verify the committed archive on the replacement before readiness and clearing
the matching recovery fence. Retain the original failed generation and its partial archive objects until explicit file
deletion, preserving Stop failures and operation receipts. A restore receipt describes saved files restored, never a
fresh capture or recovery of unsaved files.

Rejoin a starting provider instance only with positive evidence of its original machine identity. A running flag alone
does not prove that identity or guest readiness. A lost start acknowledgement cannot destroy the matching instance or
restart its bootstrap. Refuse a conflicting start or stop without replacing the existing guest.
Read the native container lifecycle flag before inspecting an instance or attempting retirement. Its stopped state
establishes absence for that Durable Object; starting and running instances remain present before guest readiness.
Inspect only a present instance, and reject missing identity metadata or inspection errors while it remains present.
An already stopped instance needs no destroy call. A failed snapshot start may fall back only after native absence.
Keep restoration progress bound to its physical guest. If that guest is lost after a partial copy, preserve the committed
source and fence the never-dispatched command. Do not apply its advanced cursor to a newly created instance. Whole local
environment-host loss may destroy its guest; application-host replacement must preserve the separate environment owner.

Qualify a real checkout on the selected hosted environment before describing that environment as able to build and ship
it. Required checks remain required. A missing Docker capability is an explicit qualification failure, not a passed
suite. Generic execution cannot establish exactly-once external writes or prove production from an assistant reply.

Startup timing, early guest status and passive inspection follow [contract 131](../131-environment-startup/CONTRACT.md).

### Checks

Lose the physical worker after a completed turn. Run ordinary recovery and read its historical receipts; verify the
session still has no replacement allocation. Send new input that needs a shell and verify it obtains a fresh lease,
restores the committed files, and executes only the newly requested command.

Write a file through a real installed session tool. Release that generation, observe its committed checkpoint and
confirmed machine stop, then run another tool in the same session and compare the restored bytes. A second session
using the same agent and environment must have its own files. Replay a delayed release after a successor starts and
verify the successor remains usable. Lose the first launch response and require one physical allocation, one shell
effect and one work claim. Hold a stop acknowledgement and verify the allocation still counts against capacity.
Fail a final archive, remove the injected fault, and retry the same guest. Verify stale allocation and file references
are refused, the original files survive, and the next allocation restores the committed repair.

Build the image and inspect pinned tool versions. Run the existing command-recovery and file-restoration smoke cases.
For a new workload, record source revision, commands, checkpoint size, restart results, and required-check outcomes in
the deployment work record. Inspect network configuration for company-specific values and review observation requests
for command bodies. Live release proof names the checked PR head, merge, workflow run, and observed deployed revision.
Exercise a multipart save and restoration across batch boundaries. Hold one part while its siblings finish, fail one
while another is held, and cancel the captured generation while parts are in flight. Require all started work to settle
before failure cleanup, and require the unchanged batch cursor until every part succeeds under its original fence.
Interrupt after immutable parts are stored and reuse them on reconciliation. Verify restored files and the absence of
a premature manifest, saved-generation claim, or activated partial home. Check batch limits without treating a timing sample
as a latency promise.
Hold or fail a background upload after a command exits. Require its durable terminal receipt and the next foreground
command to progress, with one coalesced checkpoint and honest file status. A required barrier must still wait for a
complete fresh head, and a failed drain must retain recoverable files and capacity ownership.
In `sandbox:native:check`, hold an automatic manifest write while admitting deletion. Require the previous head to
survive admission and the superseded generation to be cleaned up. Cancel before retirement and resume the same
generation. Require checkpoints for an activation, drain, or recovery to refuse deletion.
For a raised capacity, save and restore a home exceeding the former bound, and retain explicit failures above each new
bound. Establish the tar-stream size from actual written data; a sparse file's logical length alone is insufficient.
Qualify a representative compressed archive near the accepted maximum separately from ordinary small smoke
fixtures. Record actual workload size and machine disk headroom; a local transfer measurement is not hosted qualification.

Run the production sandbox and guest owners through celld with a real Docker container for local qualification. Reload
the application without replacing that guest, then destroy and restore the actual container. Record container identity,
durable file results, multipart size, and explicit cache reconstruction. Process-scope fixtures do not qualify container
isolation. Local direct networking is an explicit platform composition and cannot establish hosted egress enforcement.
After a required checkpoint fails, require a new command to return unavailable without dispatch, preserve the original
recovery identity and committed files, and verify that the refused command leaves the recovery checkpoint unblocked.
In the idle-stop fixture, withhold release acknowledgement and check that the fence holds. Then acknowledge release
and require admission on the original machine with the failed save still visible.
Refuse restoration while its provider remains active and when the selected fences or reused UUID change. Destroy the
actual guest after a failed final drain, restore its committed home through the public CLI, and require the unchanged
head and failed Stop receipt. Retry the original UUID after later maintenance without another replacement or replay.
Exercise the ordinary guest CLI and command gate through the retained gateway on native Linux and a supported macOS
Docker backend. On Linux, reject undeclared host-service ports, verify one stack's cleanup preserves another stack's
grant, and confirm guest startup cannot widen native access. Reject arbitrary fixture destinations on both platforms.
Keep failure diagnostics bounded to known identities, phases, statuses and counts before cleanup, without commands,
message bodies, output or credentials.
Finish one live SQLite inspection while another still needs its observed WAL. Verify that the remaining scan reads
the main file and WAL bytes. Confirm that an interrupted raw read reports its error without captured bytes.
Fail an ephemeral startup with unconfirmed owned cleanup and require a rejected result containing both failures without
another interrupt. Keep the retained ownership available for repair and preserve persistent interactive recovery.
Hold an installed worker's shell at an external gate and request local drain. Observe the same working allocation,
let the shell complete, then require its saved workspace, physical machine absence, and an empty drain report.
Exercise a failed save and a successful repair on its original generation before the supervisor reports completion.
Exercise both archive limits and require the diagnostic to identify the measured representation, observed bytes, and
limit while preserving the previous head and recoverable live files.
Exercise installed CLI startup, unprivileged Nix store use, and actual Node, curl, git, Nix, Java, and Bazel HTTPS verification.
Require rejection without the supplied
CA, acceptance with trusted startup configuration, and retained acceptance of both authorities after a late gateway CA.
Keep the same Bazel output base during the trust change and require a new server to download with the new authority.
Check the repository-owned Nix Bazel wrapper as well as a direct Bazel invocation, with TLS verification enabled.
Start the unprivileged guest image with an empty tmpfs at `/run` and an additional tool. Require guest readiness and
a successful command using that tool.
Lose the HTTP start acknowledgement while real bootstrap is held, then rejoin the same machine and require the exact
container identity, one bootstrap, and one command effect. Reject conflicting start and stop identities. Lose a guest
after two restored parts; require a full fresh restore or an explicit recovery fence with the committed source intact.
Run `mise -C workspaces/core run sandbox:native:check` from the factory root for the native lifecycle fixture.
An unstarted inspection must throw in that fixture; require cold startup, stopped retirement, native absence,
rejected snapshot fallback, and rejection of unproved live identity without hiding inspection failures.
Hold native capture past the foreground wait, retire the guest, then finish or reject capture. Require a late success to
remain reusable and a late failure to remain observable without private provider error text. Complete a newer capture
before an older one and require the newer snapshot and its diagnostic to survive.

### Local adaptations

Before an installation allows routine image upgrades to terminate a busy guest without a final save, qualify the
installed runtime's acknowledgement and recovery behavior together. Observe a successful file-changing tool result,
kill the physical guest before any graceful release, and require the next tool in the same session to read the exact
acknowledged bytes. Retry delivery of the original result after a lost reply. Require one result and one current
allocation owner. A superseded guest cannot publish a checkpoint or release the replacement's capacity.

Lose the guest after an external service accepts an operation but before its result is recorded. Recover the outcome
under the original identity when the destination supports it. Otherwise require an explicit uncertain outcome and
prevent automatic redispatch. Inspecting history alone must leave an idle session idle.

Apply this adoption gate to the actual guest version and capabilities of a live allocation. Preserve outstanding
writes on older guests through their normal release or a final save. Keep the documented final-save behavior for
those guests until retirement is confirmed. Publish the stronger user-facing guarantee with the qualified runtime.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## The developer image pins downloaded tools and verifies their architecture-specific checksums. {#image-checksums}

Derived from this contract’s Rules and Local adaptations.
