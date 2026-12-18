# Agent environments

An agent is a named identity with one execution slot. Sessions using the same agent keep separate conversations, files
and pending tool calls. Threads within a session share its worker environment. Attach an explicit memory store when two
sessions need to share knowledge. The installation's sandbox and an external worker both implement the Managed Agents
environment work protocol.

The agent chooses commands and follows the repository's instructions. mechane provides tools and current authority; it
does not prescribe coding, review, merge, or deployment stages.

## Access

An installation administrator can choose **Create environment** on the Console's **Agents** page, even before creating
the first agent. The same action is available under **New session**. The default uses an external worker. Select **Use
the installed worker with package-only web access** for a fixed runtime with no additional tools or hosts. If the
installation publishes an image digest, the environment pins that image. Create a new environment to change the runtime.
The confirmation shows the new environment ID.

An external worker polls an environment with its environment key. Each accepted work item grants a short-lived
credential for one session. The installed dispatcher delivers that credential to the session’s isolated guest. Public
session events, tool results, attached skills and memory use the same work protocol in both environments.

A workspace owner grants a named agent access for sessions opened by a specific workspace member or service principal.
The grant contains public variables and references to credentials already encrypted in that workspace. Use the managed
agent ID and the session creator’s principal ID when provisioning an installation. See
[Installed command access](./self-hosting.md#installed-command-access) for the CLI commands.

The installed worker checks its current lease before each Bash command. Rotating a referenced credential or revoking the
grant takes effect on the next command. Agents with delegated threads share a session computer, so those sessions
receive an empty command environment grant. External workers provision their own command credentials.

For a dedicated installed session, an owner can bind the Bash tool to one script and pass it a UUID as data. Only that
script receives the restricted credentials. The tool reports status and discards both command output streams. Give the
script only the access it needs and use a private, single-purpose session.
[Restricted command setup](./self-hosting.md#restrict-an-installed-session-to-one-command)

Configure application CLIs through their ordinary environment settings. In Softmax, the installation supplies Nexus CLI
and its service identity. Nexus owns application access, approval requests, and provider credential issuance. mechane
does not contain a GitHub App issuer or a Nexus request-service adapter. Application scopes and provider token expiry
remain with that authority owner; GitHub repository protection still decides whether a merge is allowed.

The worker resolves credentials at dispatch. Durable execution state stores references. Ordinary commands redact
credentials from retained output. Code that receives credentials can copy them deliberately, so scope the grant to code
you trust with those values.

## Installed worker scheduling

Send the prompt before waiting for an installed computer. Opening a session or running a model alone uses no machine. A
pending worker tool on any thread can request one. External workers still poll their environments.

Direct wakes, retries and scheduled checks use the same queue. Within each workspace the oldest eligible request goes
first. A grant moves that workspace behind other waiting workspaces. The dispatcher checks current tool demand before
reserving capacity and again before starting the worker. If it cannot read the session, it defers that request.

If a five-minute startup lease expires without a heartbeat, the first retry waits at least one minute after expiry. The
delay doubles after each failure up to 64 minutes. After two failures the request yields to other eligible work. Only
one such retry can start at a time across the installation. Unconfirmed releases still count against both limits.

A workspace dispatch hold keeps pending calls intact. The dispatcher records which requests still need a computer. An
owner can admit a single session or [allow fresh work during recovery](#admit-fresh-work-during-recovery). Receipt
reconciliation runs separately and can continue even at full capacity.

## Tools and files

The generic image includes the developer tools needed to clone, edit, test, and publish repositories, plus Chromium, a
display server, and media encoding. Repository pins remain authoritative. The standard Managed Agents toolset runs in
the installed worker. The native compute service also keeps process, browser and evidence receipts for installation
operators.

Nix runs as the guest user with flakes enabled. Its single-user store lives at `/nix`, outside the durable home; the
outer container owns isolation. Use the repository's flake or setup entrypoint for Bazel and other pinned toolchains.
The store is disposable and may be rebuilt after machine replacement. Installation and gateway certificate authorities
are projected into PEM and Java trust stores in scratch, including `NIX_SSL_CERT_FILE` and `JAVA_TOOL_OPTIONS`. Keep
certificate verification enabled when a tool downloads dependencies.

Configure installation-owned CLIs through `sandboxes.additional_tools` in the
[Cloudflare module](../infrastructure/modules/cloudflare/variables.tf). The
[tool manifest](../packages/shared/sandbox-wire/src/tools/schemas.ts) declares platform archives, SHA-256 digests,
executable paths, and expected version output. Bootstrap verifies the archive and executable before guest readiness. A
failed pin prevents startup. These verified tools live in machine scratch, lead the child `PATH`, and are installed
again on a fresh machine. Company CLIs such as Nexus remain explicit installation choices.

Use `sandboxes.web_access: "public"` for general browsing, or the default `packages` mode with explicit
`additional_hosts`. Both modes retain the outbound gateway. Public browsing does not authorize private destinations or
general access to the installation’s control plane. The gateway forwards the worker’s scoped operations only to the
installation’s canonical origin. The application checks the active lease and session on each request. Development
servers use loopback inside their own sandbox.

New personal and shared workspaces list an installed environment named **mechane sandbox**. Select the installed
environment when creating a session. Compute starts when an authorized session needs it, subject to the workspace’s
budget and sandbox policy.

The installed worker starts in `/workspace`. Its backing directory lives under the guest home, so checkouts, uncommitted
changes and ordinary notes follow the session when its machine is replaced. Every thread in that session uses the same
files. A second session gets its own workspace, even when both sessions select the same agent and environment. The SDK
mounts attached memory stores outside the home. Installed sessions restore the portable home and load the session’s
current memory resources on the next allocation. External workers decide how to store and recover their own files.

On an installed guest qualified for durable tool results, a successful file-changing tool result means the workspace
edit is saved. For example, if Bash edits a file and you receive the successful tool result, the next tool in the same
session can read those bytes after a machine replacement. Later edits can supersede them. Background processes and
writes still in flight can be interrupted. An interrupted external action with an unknown outcome needs reconciliation
before anyone repeats it.

Older guests can deliver a result before the workspace save completes. Let their normal stop operation finish to
preserve their latest files. The environment report records the committed generation, capture or restore progress, and
any failure. See the [guest recovery contract](../.contracts/122-developer-environments/CONTRACT.md#local-adaptations).

When you stop a persistent local stack or apply new environment source, the supervisor holds new launches and lets
active workers finish. It waits for their files to be saved and their machines to stop before replacing the host. A
failed save leaves the host available. The stack's `owner.json` identifies the session, allocation generation, and
reason so you can inspect its computer and retry the checkpoint.

Keep reproducible caches and build output in scratch locations; archive limits remain explicit. A failed save preserves
the previous committed generation and live files for recovery. Portable archives exclude browser profiles, cookies, and
private capture scratch.

A background save failure does not change a terminal command result. Historical persistence-failed receipts retain their
original status and any known exit code or timeout. Older receipts that omitted the outcome remain unknown; output text
is not evidence of an exit code.

The guest declares `MECHANE_CACHE_HOME` outside the home and supplies tool-specific npm, Bun, uv, pip, mise, and Go
cache paths there. Pinned mise installs are reconstructed after machine replacement. The checkpoint includes every home
file, including Git metadata, ignored files and existing caches. Move only identified reproducible files during explicit
recovery. See the tools' directory settings for [mise](https://mise.jdx.dev/directories.html),
[Bun](https://bun.com/docs/pm/global-cache), and [uv](https://docs.astral.sh/uv/concepts/cache/#cache-directory).

Run Cargo 1.91 or newer from the guest home or a checkout under `/workspace` to keep intermediate builds in scratch. The
guest sets [`build.build-dir`](https://doc.rust-lang.org/cargo/reference/config.html#buildbuild-dir) using Cargo’s
workspace path hash, so separate checkouts keep separate caches. Final artifacts still follow Cargo’s target directory
setting. Existing `target/` trees stay in place and count toward the checkpoint limit.

Set `build.build-dir` in the project or home `.cargo/config.toml` to override this default. If you use a custom
`CARGO_HOME` outside the checkout’s ancestors, set `CARGO_BUILD_BUILD_DIR` to override the guest setting.

The portable home has separate 2 GiB limits for the uncompressed tar stream and the gzip archive. Tar headers and
padding count toward the first limit. The guest streams directly into compressed parts. If a differential crosses 32 MiB
compressed, the guest discards those unpublished parts and captures a full archive under the same freeze. The
five-minute checkpoint and restore deadlines can also limit a home before it reaches the byte ceilings.

Allow space for the home, tools, caches, build scratch and filesystem overhead. Restoration also needs room for the
downloaded parts, the joined archives and a private copy of the restored files. Before pausing writers and before
writing each archive part, the guest checks that the staging filesystem can keep 64 MiB free. Other writes can still
consume that space. A `staging_disk` refusal can report the pending write size and available space after this reserve.

The guest and Worker share these limits. Roll them out together after committing the existing guest's files; a new
Worker cannot raise a limit compiled into an already-running guest. Older components may reject a new checkpoint at
their lower admission limit, even though archive and part formats are unchanged. Preserve unsaved live files before
replacing an older guest. Move only identified, reproducible data when recovery requires reducing its home first.

When Console reports a tar or gzip limit, the recorded bytes include the first chunk that crossed the limit. That count
is a lower bound. The guest stops before it can publish a complete archive. A failed capture releases its writer freeze,
so even an idle session can have a changing home. Preserve the original machine and reservation. Check the entire home,
including ignored files, before planning a correction with the owner. Directory names alone cannot establish that files
are reproducible. An earlier checkpoint cannot establish what changed since that save.

Checkpoint uploads and restoration use bounded parallel batches with separate limits. Each batch waits for every started
transfer to settle before advancing its fenced cursor or handling failure. Both paths validate part sizes and archive
metadata; restoration verifies the complete archive checksum. After capture, a background upload can proceed beside new
commands. A file barrier waits for its own complete generation. When investigating latency, record archive bytes,
transferred bytes, part count, and capture, upload, or restore time separately from command execution.

New generations publish an immutable manifest after their archive parts and before the head commits. Restoration
verifies that manifest's digest. Existing committed generations retain their original inline metadata and archive
verification. Cloudflare-native snapshots are not the portable-home authority and are not required locally.

Inspect the installed session’s workspace report for the stop phase, committed generation, transfer cursor, and recovery
action. A stop completes after the provider confirms the machine has gone. A failed final archive keeps the original
guest available for file repair while it is still alive.

The workspace report's `environment.durability.lastSave` shows the committed archive mode, uploaded bytes and parts, and
the full baseline generation for a differential. A read keeps a sleeping guest asleep. In Worker logs, filter
`sandbox.checkpoint_committed` by machine or generation. Use `committedAtMs` to find the latest successful save. Compare
`purpose` (`Drain` or `InstalledTool`) and `elapsedMs` with `sandbox.restore_stage` to separate final-save time from
replacement startup and transfer.

For guests that report capture measurements, `sandbox.checkpoint_captured` shows the local archive before upload.
Compare `tarBytes` and `gzipBytes` with their respective limits. On a differential these describe the change only.
`estimatedTarBytes` estimates a full GNU tar archive including headers, file padding, long names and end records. It
counts hard links once. Directory listings and link order can change the true size.

Investigate `isUnderPressure` when either stream or the estimated full archive reaches 80% of its limit. Without a tar
estimate, the warning uses `inventoryBytes` when available, which excludes tar framing. A reused archive has no new tar
measurement. Check the committed generation separately before retiring a machine.

While a recovery guest is retained, check `sandbox.recovery_alarm` by machine. `provider_connected` records a successful
provider connection. Guest health and file recovery require separate checks. Investigate `ownership_unverified`,
`renewal_unknown`, `guest_unavailable` or a missing expected alarm promptly. None establish that a guest has been
retired.

Installed shutdown can upload a cumulative change against the last full archive while writers stay frozen. A replacement
can reuse its verified restored change if every path, file content and tracked attribute still matches. It keeps at most
one compressed part for reuse and gives the optional startup scan two seconds. If either bound is exceeded, or the
restored workspace changes, the next installed save establishes a full baseline.

### Hold installed sessions during recovery

Before freeing a computer, a workspace owner can pause dispatch in that workspace. Record the current state first. Use
the installation's matching CLI and confirm the workspace ID. A full hold needs no revision and takes effect even during
recovery.

```sh
mechane --workspace "$WORKSPACE" workspace dispatch show
mechane --workspace "$WORKSPACE" workspace dispatch hold
mechane --workspace "$WORKSPACE" workspace dispatch show
```

The hold blocks installed model starts and retries, computer starts, resumed handoffs and new tool calls. This includes
coordinator publications, custom tools and MCP. Intake, active heartbeats, file preservation, result reconciliation and
retirement can continue. A hold cannot recall a request that has already reached a guest, client or external service.
Check the original action and result before admitting more work.

Keep a compatible Worker, Durable Objects and database throughout recovery. Never roll back to a version that ignores
dispatch holds. Older dispatchers that understand holds see a full hold during recovery, but older event writers can
still admit unsigned input. Upgrade every event writer before enabling recovery, including during mixed-version
deployments.

Open **Computer** in Console to inspect the original session. An owner can see the pending calls, last committed files
and the failed save when the records are available. A missing observation leaves the outcome unknown. Correct the cause
before requesting repair. Follow the same repair receipt after a timeout. If the target changed, refresh the evidence.
After a repair commits, wait for a new frozen final save and confirmed physical release.

A repair receipt starts another release check. While a previously blocked release is pending, an open repair incident
keeps its original start time. A pending release alone cannot open an incident. If the computer disappears before its
files can be verified, its slot becomes free and the affected session stays in `recovering`. Check the session's files
before treating the work as recovered.

The `managed.installed.progress` event separates observed waiting calls that policy permits (`runnableCount`) from those
that a hold or policy blocks (`blockedDemandCount`). `unverifiedDemandCount` counts due candidates whose last
observation is missing or inconclusive, including blocked candidates. `oldestDemandAtMs` covers both groups of observed
waiters. A complete runnable scan with zero runnable calls can therefore coexist with a paused backlog. Recheck each
intended session before lifting a hold.

Compare `oldestRunnableAtMs`, `oldestBlockedAtMs` and `oldestUnverifiedAtMs` to find the longest waits in each group.
The corresponding `oldestRunnableObservationAtMs`, `oldestBlockedObservationAtMs` and `oldestUnverifiedObservationAtMs`
date each group's least recent probe. Timestamps are Unix milliseconds. Zero means the group is empty or a probe
timestamp is missing. The sweep can collect observations after its scheduled `sweepAtMs`.

Investigate a `stalled_runnable` incident when the same oldest eligible job waits across two consecutive minute sweeps.
Check the workspace limit even when the installation has spare computers. Unrelated allocations cannot clear that wait.
`lastReleasedAtMs` records the latest completed release, excluding cases that still require file recovery.

External monitors can read `installed_progress` from `GET /api/v1/readiness`. This summary omits counts, times and
identifiers and does not affect deployment readiness. Treat a missing field in an older response as `unknown`.

- A future sweep time returns `unknown`. No sweep in the past two minutes returns `sweep_missing`.
- With a recent sweep, `stalled_runnable` takes priority over `repair_required`. Check Worker logs for both incidents.
- Otherwise, an incomplete scan or a probe at least 20 minutes old returns `unknown`. A fresh complete scan returns
  `ok`, even when a hold blocks work.

### Admit fresh work during recovery

Use recovery when the installation workspace can accept new requests but older actions still need reconciliation. Start
from a full hold without a session exception. Configure a
[trusted OIDC source](./self-hosting.md#managed-agents-client-authentication) that can verify the original input time
and context. Set `ISSUER` to its exact issuer URL and `AGENT_IDS` to a JSON array of active Managed Agent IDs, such as
`'["agent_primary","agent_reviewer"]'`.

Read `workspace dispatch show` before changing admission. Set `REVISION` to the revision you reviewed in that workspace.
After a conflict or timeout, inspect the current state again before retrying.

```sh
mechane --workspace "$WORKSPACE" workspace dispatch recover \
  --revision "$REVISION" --trusted-issuer "$ISSUER" --agent-ids "$AGENT_IDS"
mechane --workspace "$WORKSPACE" --output json workspace dispatch show
```

Check `result.recovery` for the issuer, agents, server cutoff (`since`) and `paused: false`. The full hold remains in
`result.hold`. Existing sessions stay held. Both the new session and its original input must be newer than the cutoff.
The sender must pin the agent version and create an empty session without overrides or a scheduled deployment. Send
events separately with the same verified creator, context UUID and original input time. A later event cannot make a held
session eligible.

Use `workspace dispatch hold` to pause immediately. To continue, repeat `recover` with the same issuer and agents and
the new revision. The original cutoff stays in force. Sessions admitted during the pause can then run. Neither `resume`
nor `--allow-session` works during active or paused recovery.

Keep every writer on a release that verifies signed origins and gates model and tool starts, even during a pause. Older
releases may reject `trusted_source_group`, admit unsigned input or start models during a hold. Restore a compatible
release or fix forward. If any writer admitted unverified input, keep the workspace paused and inspect affected
sessions. Retire that generation under the full hold. Start a new generation only after every writer is safe.

### Cancel one obsolete request

During active recovery, a workspace owner can end a held session whose computer request predates recovery and never
started. Use this only when the owner has decided to abandon the original task and any queued input. Cancellation keeps
the session history, files, usage and receipts. It leaves the recovery policy and other sessions alone. It cannot undo
earlier actions or close tasks in an external system.

Sign in to the CLI as a workspace owner. Cancellation requires a current owner key, including when recovery resumes an
interrupted write. Read the current revision and identify the exact session and work request in the installation
records. For an expired start, also supply `--lease-id "$LEASE_ID"`. Omit that flag for a queued request.

```sh
umask 077
mechane --workspace "$WORKSPACE" --output json workspace dispatch inspect-held \
  --revision "$REVISION" --session-id "$SESSION" --work-id "$WORK_ID" > review.json
jq .result review.json
```

Compare the tool call and **every pending event ID** with the originating system. Check for later assignments and
commands with an uncertain result. Keep the session held if anything is unclear. An empty pending list means no
additional inputs were waiting when you inspected the call.

```sh
mechane --workspace "$WORKSPACE" --output json workspace dispatch cancel-held \
  --review "$(jq -ce .result review.json)"
```

The command checks the original request and session again before ending them. A change to the session or its inputs
invalidates the review. After a conflict, inspect the request again and reconcile the difference. After a timeout, retry
with the same review and owner account to retrieve the receipt, even after rotating your key.

Confirm that the session ended and its request stayed stopped. Check the dispatch revision again.

### Return to ordinary dispatch

Reconcile the original commands, files and external effects with their owners. Keep recovery in place while an outcome
remains uncertain. Once reconciliation is complete, pause recovery and review the new revision. Running
`mechane --workspace "$WORKSPACE" workspace dispatch finish-recovery --revision "$REVISION"` permanently removes that
cutoff and leaves a full hold.

Outside recovery, use the current revision to admit a single session with
`mechane --workspace "$WORKSPACE" workspace dispatch hold --allow-session "$SESSION" --revision "$REVISION"`. This
permits all its eligible actions. Verify results, files and shutdown, then restore the full hold.

To reopen the workspace, inspect the hold and review the latest revision again. Run
`mechane --workspace "$WORKSPACE" workspace dispatch resume --revision "$REVISION"` only when all pending work can
safely run. This can release older commands immediately.

### Follow a file repair

For an installed session with installation API access, read
`GET /internal/managed/sessions/{sessionId}/computer/allocation` and the adjacent `workspace` resource. A workspace
owner can retry a failed final save while the allocation is releasing. POST its observed `generation`, `machineId`,
`recoveryGeneration`, and `committedGeneration` to `…/computer/workspace/recovery-checkpoints/{operationId}`. Use GET on
that same URL to follow the file repair. A changed generation or a different guest returns HTTP 409. Normal session
release resumes shutdown after the save.

A lost start acknowledgement rejoins the positively identified guest. A conflicting identity is refused. Application
restarts preserve the separate environment owner and its guest. If the environment host itself loses a guest during
restoration, its old partial-copy cursor cannot activate a replacement; the committed source remains preserved behind an
explicit recovery fence.

| Resource                           | Lifetime                                                                                               |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Committed home files               | Restore from the last committed generation after machine replacement.                                  |
| Managed process or browser session | Exists only on its original machine; saved files do not restore process memory or browser login.       |
| Ready screenshot or recording      | Remains in private evidence storage after machine replacement, independently of workspace generations. |

When a foreground command loses its result, inspect the affected branch, PR, deployment, or other external system before
repeating a write. A machine replacement can recover committed files and still leave the command’s outcome uncertain.

## Development servers

Inside SDK Bash, use `mechane-computer GET processes` to list servers and watchers. Start one with
`mechane-computer POST "processes/$id" '{"command":"make serve"}'`, using a new UUID for `id`. Save the returned machine
and process handle. Read that handle for state and bounded output, or stop its process group. The
[guest CLI documentation](../packages/node/guest/README.md#installed-session-computer) describes receipt polling.

An installed session records each process exit, stop, or loss together with its originating action, work ID, and lease
generation. To check an earlier process, read
`GET /internal/managed/sessions/{sessionId}/computer/completions/{processId}` with a workspace credential authorized for
that session. The collection at `…/computer/completions` returns the latest 20 receipts. Supply its `nextAfter` cursor
as `after` to read the next page. Reading receipts leaves the agent idle and preserves the machine's idle deadline. Use
the process handle to read bounded output.

Checkpoint status is reported separately. An exited process can have unsaved files. A later checkpoint failure preserves
the original exit code and work identity.

Managed processes receive the current granted environment at startup. Reads and stops do not renew credentials or prove
provider revocation. Later privileged work uses a fresh application operation and current authority. A running process
is not a promise that its startup credentials are still valid.

An installed process starts in the same `/workspace` directory as the SDK Bash tool, so a relative path names the same
checked-out file from either tool.

Running means the process started. Inspect its output and application response before treating it as ready. Exited
includes an exit code; Stopped records an explicit stop; Lost means the original machine cannot supply the process. Lost
work never restarts automatically. An incomplete log tail reports omitted bytes.

Background processes survive individual tool calls while the same guest runs. A status read leaves the worker’s idle
deadline unchanged. Inspect the existing handle after reconnecting. On ordinary release, the runtime quiesces the guest,
saves its home and shuts it down. Machine replacement starts new processes only when the agent requests them. An abrupt
loss can leave the files at the last committed generation. Check process receipts and checkpoint status separately when
diagnosing an interrupted task.

## Browser interaction

The same model operates Chromium beside its checkout and development server. Use the server's observed loopback URL. The
browser tools cover tabs, navigation, observed targets, clicks, typing, scrolling, keys, screenshots, recordings, and
bounded console/network diagnostics. Their argument schemas are linked from the native tool definitions.

Observe the page before selecting a target. References belong to that observation; refresh stale references rather than
guessing. Pixel clicks use the observed viewport. Omitted targets, logs, or image previews are reported explicitly. An
interrupted action with no confirmed result remains uncertain. Inspect the page and any external effect before choosing
a new action; recovering an activation does not prove a click failed.

The private browser profile does not inherit a user's personal session. A Nexus CLI API key also does not by itself sign
the browser into Nexus. Use an application-supported agent login or an appropriate local fixture. Describe a Storybook
or synthetic-authentication check as synthetic coverage, and keep production authentication checks separate.

Chromium's sandbox stays enabled by default. An operator may set `sandboxes.browser_sandbox_disabled` explicitly after
qualifying the host; startup never silently retries with weaker isolation. The browser trusts the runtime's gateway
certificate without disabling TLS checks. Native desktop dialogs and human browser takeover are outside this interface.

## PR evidence

Explicit screenshot and recording tools save captures. Ordinary observations supply transient previews. The native tool
result includes actual image content when a bounded preview is available. Full images and videos stay outside the
conversation, in private R2 storage owned by the sandbox service.

A ready capture returns its signed-in Console link in `evidence.viewer_url`. To retrieve it later, run
`mechane-computer GET "evidence/$id"` and read `viewer_url`. Use that URL as proof in the PR. The link keeps the session
and capture identity when the machine is replaced. The recording descriptor reports measured duration, media type, size,
and checksum. Pending and failed captures have no downloadable media.

Reviewers sign in with a workspace identity authorized to read the capture’s session. The application Worker checks that
authority on each metadata and media read, including video ranges. Sign-in returns the reviewer to the linked capture.
Removing membership also removes access through a previously shared link. Provider uploads are separate application
operations with their own authority; a copied attachment follows that provider's access policy independently of this
original.

Use `mechane-computer GET "evidence/$id/content" > capture.png` to stream the stored original from an installed session;
choose the filename for its media type. Compare its checksum with the artifact metadata before publishing. For a
verified copy in the session’s home, use `mechane-computer POST "evidence/$id/export"`. It returns the stored file’s
path, SHA-256, media type, size, and machine ID. The exported copy joins the next home checkpoint. Removing that local
copy preserves the original in evidence storage.

Capture metadata identifies the original environment and native invocation, URL, time, dimensions, and digest. Supply
the inspected repository path when requesting Git provenance. The runtime records its actual head and dirty state, or
states that provenance is unavailable. A checkout head alone does not prove which revision a remote page serves.

Describe the interaction and observed outcome beside each link. Keep three claims separate: the capture was saved, the
required application checks passed, and the deployed revision was verified. A screenshot of a component fixture can
support a visual review without claiming production authentication, real data, or a complete end-to-end flow.

## Notifications and communication

The [notification guide](notifications.md) describes how an application starts a session or sends a follow-up. A session
can release the agent's execution slot while a person considers a tool request. Return the decision to the originating
session and call. Check current permission before a new external operation.

Read assistant replies from session events. Sending a Slack reply, reacting to a message or updating a PR requires an
explicit tool call to the configured CLI or MCP service. A completed turn does not publish to another application.

A durable receipt ties a previously admitted effect to its actual tool call. If a worker disconnects while an effect may
be running, inspect the receipt before repeating the operation. Keep uncertainty visible to the caller.

## Qualification

Before publishing a runtime, accept one built candidate with real Postgres and deterministic providers through the
[distribution owner](../packages/node/distribution/README.md). Its complete retained catalog exercises those exact
bytes. Separately qualify affected hosted capabilities, network policy, repositories, and credentials. A missing
required tool or environment capability is a visible limitation, never a passed suite.

Exercise process identity, cancellation, machine loss, and a live writer during checkpointing. Exercise browser controls
and native image output through the integrated tool boundary, then decode recordings and inspect their frames. Verify
private media access after membership removal, ranged playback, and a viewer link through sign-in. A host fixture or
synthetic provider does not qualify hosted containment or production browser authentication.

Earlier isolated browser and storage probes are supporting evidence for their components. They do not establish that the
integrated native runtime or its deployment passed. Record current acceptance in the delivery issue rather than turning
this guide into a release receipt.

The coding flow starts with a real Slack request and ends with a verified deployed revision in that thread. Keep the
checked PR head, merge, release, and deployed revision in the delivery work record. The repository owns its build and
release instructions; mechane owns generic execution, identity, and durable recovery.
