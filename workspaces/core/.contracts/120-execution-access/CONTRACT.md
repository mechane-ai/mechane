---
id: execution-access
kind: boundary
owner: mechane
governs:
  - "packages/worker/managed-store/src/store/managed/program*.ts"
  - "packages/worker/server/src/programs/**"
  - "packages/worker/server/src/control/exo-program.ts"
  - "packages/worker/managed-store/src/store/managed/exo-wake*.ts"
  - "packages/worker/managed-store/src/store/managed/exo-pairing*.ts"
  - "packages/browser/console-data/src/exo-handoff.ts"
  - "packages/browser/console/src/screens/exo-pairing-consent.tsx"
  - "packages/browser/console-views/src/exo-pairing.tsx"
  - "packages/shared/protocol/src/operations/routines/exo-wake-operations.ts"
  - "packages/node/cli/src/runs/programs/**"
  - "packages/node/commands/src/declarations/access/program-commands.ts"
  - "packages/shared/protocol/src/operations/programs/**"
  - "packages/worker/runtime/**"
  - "packages/worker/server/src/mcp-connections/**"
  - "packages/worker/managed-store/src/store/managed/mcp-*.ts"
  - "packages/worker/managed-store/src/store/managed/exo-import*.ts"
  - "packages/worker/managed-store/src/store/managed/exo-run*.ts"
  - "packages/worker/server/src/control/exo-run-start.ts"
  - "packages/worker/managed-store/src/store/managed/vault-resolve.ts"
  - "packages/worker/authority-store/src/store/managed-budget.ts"
  - "packages/worker/authority-store/src/store/managed-session-usage.ts"
  - "packages/worker/authority-store/src/store/provider-attempts.ts"
  - "packages/worker/server/src/exo-imports/**"
  - "packages/shared/protocol/src/operations/exo-imports/**"
  - "packages/browser/console-data/src/exo-imports.ts"
  - "packages/browser/console-views/src/exo-imports.tsx"
  - "packages/browser/console/src/screens/exo-import-consent.tsx"
  - "packages/node/cli/src/runs/sessions/*wake*.ts"
  - "packages/node/cli/src/runs/sessions/run-sealed-access.ts"
  - "packages/worker/model-gateway/src/provider-funding.ts"
  - "packages/node/cli/src/settings/wake-approval-draft.ts"
  - "packages/node/commands/src/declarations/access/session-wake-commands.ts"
  - "packages/shared/protocol/src/operations/mcp-connections/**"
  - "packages/browser/console/src/screens/personal-connections.tsx"
  - "packages/worker/control-store/**"
  - "packages/worker/server/src/sandboxes/**"
  - "packages/worker/server/src/managed/installed-*.ts"
  - "packages/worker/server/src/managed/execution-access.ts"
  - "packages/worker/managed-store/src/store/managed/installed-command-access.ts"
  - "packages/worker/authority-store/src/store/api/configuration/{authority,execution}.ts"
  - "packages/shared/protocol/src/operations/credentials/**"
  - "packages/shared/protocol/src/operations/execution-access/**"
  - "packages/shared/sandbox-wire/src/**"
  - "packages/worker/sandbox*/src/**"
  - "packages/node/guest/src/executions/**"
  - "packages/node/guest/src/managed-work/**"
---

# Execution access

Give tools only current environment authority and keep credentials out of durable execution records.

### Rules

Keep one installed command grant per workspace, managed agent and authorized session creator. A workspace owner sets
or revokes the grant. Record the actor, the target and the result without recording credential values. A renamed
agent retains its identity. Another agent with the same name, a session event and a copied configuration confer
no command authority.

Release command credentials only to the active installation-owned worker for the specified session. Match its current
work lease and allocation generation, its creator and the agent pinned in the catalog. External workers provision
their own credentials. A shared computer for a multiagent roster receives an empty command grant, as does an
eligible session that lacks a binding.

Keep grants generic: public environment variables and encrypted credential references. Resolve references immediately
before dispatch and inject values only into the authorized command environment. Recheck the grant for each new effect.
Provider-specific issuance, scope validation, expiry, and revocation belong to the configured application or credential
service. A refused credential never selects a broader identity or an operator's credential.

For MCP, the current connection and grant read after discovery admits that one call. Later grant revocation governs
subsequent calls. Native execution and current workspace-policy checks remain additional dispatch vetoes; admission
does not bypass them.

Keep credential values out of durable task arguments, checkpoints, model serialization, tool traces, command receipts,
managed Git configuration, and file checkpoints. Resolve live clients inside trusted steps. Read, list, and stop
operations observe their original execution without issuing fresh startup credentials. Revocation affects subsequent
dispatch; it cannot undo an external effect already authorized or recall a credential from a running process.

Redact injected values before bounding and retaining output. A guest can deliberately copy credentials it is authorized
to receive; redaction limits accidental disclosure rather than restricting arbitrary granted code.

Capture inspectable bash input once after resolving that command's actual secrets and before dispatch. Redact values
before bounding the snapshot and omit environment values. Only a freshly created execution receipt can gain a snapshot.
A resumed receipt with no snapshot keeps its input unavailable, including a crash between receipt creation and capture.
Project only safe input and allowlisted result fields through authorized traces. Bound previews and the serialized
collection, with explicit omission notices. Never reconstruct historical redaction from raw messages or current secrets.
Keep inspection data out of the immutable execution request and its replay comparison.

Authenticate application-to-sandbox calls separately from command credentials. Bind stable sandbox and execution identities to
the admitted workspace and mech. Refuse changed input under an existing execution ID. Observe the original receipt after
an uncertain response instead of dispatching another effect. Check the active owner's fence and notification watermark
before a fresh effect, as required by contract 124; a refused dispatch must not allocate compute or mint credentials.

Keep terminal command receipts independent of background file uploads. Observe the original exit, timeout, and bounded
output without resolving fresh credentials or waiting for a remote snapshot. File-checkpoint status is separate evidence;
an execution receipt alone cannot establish saved files, safe machine retirement, or external publication success.

Apply the workspace's current `machines` limit before physical acquisition. The capacity owner coordinates command and
maintenance starts. Check policy and reserve under one workspace lock so concurrent mechs cannot exceed it. Reusing an
allocated machine consumes no additional slot. A zero limit refuses commands even on an already warm machine.

Keep allocation while machine stop or required checkpoint is unresolved. Completion, timeout, failed start, and missing
responses do not release capacity. Release only after confirmed physical stop matches the mech's reservation and machine.
Retain the released reservation's sequence so delayed callbacks cannot revive it or release its replacement. Authenticate
callbacks with the service credential, never a guest key.

Personal connections bind the workspace, owning principal, installed provider and chosen tools. Bind pending
authorization to the browser session. A new consent replaces the connection identity. A read requires a current
connection at dispatch and before returning the result. Disconnect locally even if remote revocation fails.
An owner read sends no request to a model. Never save its arguments or result in sessions, shared caches or logs.

Treat wake approval, command installation and source authorization as separate decisions. For a direct wake, bind
the owner's reviewed script, public variables, secret references and session to the approved grant. Save the private
target only after verifying the live binding. Resume interrupted setup with the same request and command. Never
substitute a message target when verification fails. Direct setup may replace an existing command only when
the owner identifies its current direct wake grant. Check that identity in the transaction that changes access.

An owner may approve several exo imports of one kind together. Match the owner's GitHub subject across services and
check current ownership of the target workspace. Authenticate the exchange with exo. Before installing each source,
recheck the reviewed selection, including provider settings. Completing one source preserves approval for the rest.
Keep enrollment keys and wake credentials out of the browser handoff.

Leave Google credentials in exo. Accept the Garmin key only in the Console installation request for a new Garmin
source. Store it encrypted under a separate reference per grant. Bind its fingerprint to the restricted command.
Keep the key out of exo, URLs, session history and logs. Renewal retains the existing key.

Give each source its own agent, session, enrollment credential and wake grant. Verify the reviewed program bytes.
Commit the grant and its execution access together. Reuse the session on retry within a batch. A replacement gets
a new session even if the exo agent ID stays the same. Renewal preserves the grant ID, session, execution mode and
program. It cannot revive a revoked grant.

A message wake alone authorizes neither sealed runs nor live programs. For sealed runs, require the Personal
workspace owner to approve paid sessions explicitly. Accept a dedicated sealed grant or separate consent on
a current message grant they issued for their own session. Exclude command grants and hosted import sessions.
Never infer consent from existing grants. Renewal clears consent. A later approval cannot restore a prior run's
authority.

The anchoring session only locates the grant and receives nothing. mechane defines each sealed run. Pin one
agent version with one MCP server and one `mcp_toolset`, both named `exo`, with default policy `always_allow`.
Exclude other tools, skills and callable agents. Allocate no computer for model-only turns. Return the digest
of the pinned version as the [worked run exchange](../../docs/notifications.md#start-and-replay) defines it.

Keep the run bearer only in the tier vault's single static credential for the exo MCP URL. Bind it to the exact
workspace, occurrence and session. Keep it out of the run record, deployment, session, events and logs. A paused
tier refuses new runs. A running session blocks replacement of the tier's bearer. Archiving a tier deployment
allows the next run to recreate it.

A skill approval must disclose model access, edit scope, Bash access and cost. Bind its encrypted enrollment to the
exact assignment. Release it only to the authenticated run check and the dedicated session's leased shell. Check
current ownership, grant, session and program before use. Never substitute a skill for a direct command or fall back
to a workspace credential. A skill cannot receive a provider key.

For direct commands, verify the launcher and release the run UUID only once per admitted tool call. If the worker dies before claiming the command, a
replacement lease can claim the same pending call. An interrupt prevents a new dispatch. After the claim,
report a missing result as uncertain. Never start another command for that admission.

### Checks

Run `mise -C workspaces/core run server:native:check` from the root. Verify issuer and endpoint checks, tool
selection, and rejection of credential echoes. Try the same connection from another owner. Disconnect during
a synthetic read and confirm the result never reaches the caller. Inspect stored state for the synthetic text.

Interrupt direct setup after approval and after installation. Check that the original request recovers the same
binding and a changed script cannot resume it. Try a stale replacement ID and verify the current grant survives.
Simulate worker loss before and after the claim. Replay each wake. Verify one event ID per occurrence, at most
one release of the UUID per event, no model submission and no command output in history.

Review two imports, change one program or activity owner and check that the stale approval fails. Interrupt setup
after the first installation. Retry and verify distinct sessions with one grant each. Revoke one grant and check that
the other still works. Replace an import with the same exo agent ID and check that retry returns the new session.
Try the same request as another workspace owner with a different GitHub identity.
Try supplying a Garmin key on a renewal and on a Google import. Check that both fail before enrollment.

Exercise the packaged API and command path with current and revoked grants, a foreign workspace, a reused execution ID,
and a lost response. Inspect emitted output and persisted records for fixture secrets. A new-notification refusal must
leave no execution, credential-issuance, or machine-acquisition effect.

Try a sealed run before consent, then grant it in a Personal workspace with sandboxes off. Check the pinned
tools, digest, model-only turn, replay and paused refusal. Inspect storage and logs for the run bearer. Try
the earlier session after its tier rotates credentials. Revoke consent or renew the grant between reservation and
dispatch and verify that neither paid dispatch nor credential lookup succeeds.

Run a CLI command under the admitted agent and principal. Rotate and revoke the referenced credential between
commands. Check the shell and retained output. Repeat with a different session creator and a replaced worker lease.

Inspect a nonzero result, missing historical input, and bounded output through the same trace. Verify native tool
completion preserves the exit code, replay preserves its original snapshot, and missing input cannot fall back to raw
model messages. Observe a running process without fresh credential resolution or a replacement command.

Extend the representative compute flow with a zero limit, concurrent mechs at a one-machine limit, reuse, and a host
restart. Failed checkpoint or stop retains its slot; confirmed release makes it available once. Exercise duplicate and
delayed callbacks against a replacement reservation. Qualify application CLI authority at its owning service boundary.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## An installed command grant is scoped to its workspace, agent, and authorized session creator. {#command-grants}

Derived from this contract’s Rules and Local adaptations.

## An exo command grant binds a fresh wake grant to one immutable installed command digest. {#wake-digest}

Derived from the installed command controls in [self-hosting](../../docs/self-hosting.md#run-exo-work-without-a-model-turn).

## A grouped approval installs only the reviewed sources and keeps each grant independently revocable. {#import-review}

Derived from the [hosted import review](../../docs/notifications.md#approve-hosted-imports-together) and the
[approval check](../../packages/worker/server/testing/exo-imports.ts).

## Only the installed worker lease exposed to the pending wake tool can claim its run reference once, without a model submission. {#lease-claim}

Derived from the direct admission and replay scenarios in [managed admission](../../packages/worker/runtime/testing/managed-admission.ts).

## A replacement lease can recover only an unclaimed, uninterrupted direct wake. {#wake-recovery}

Derived from the [worker loss scenarios](../../packages/worker/runtime/testing/managed-admission.ts).

## A direct exo approval authorizes one named program or sealed runs, never both. {#exo-pairing}

Derived from the [owner review](../../docs/programs.md#approve-execution) and the
[handoff checks](../../packages/worker/server/testing/exo-imports.ts).

Accept only an authenticated browser approval by the Personal workspace owner who created the agent and session.
Verify the same GitHub subject with exo over the registered server connection. Require an unexpired ticket for
the exo workspace. Bind review to the browser session, both workspaces, the selected session, the purpose and
the term. For programs, include the Dataset, name and active tested revision. Show cost and duration limits before
granting paid runs. Recheck the request and current authority before issuing access.

Commit the grant and its permission together. Send the credential only to the fixed exo completion endpoint.
Recover the same grant and credential after a lost response. Never extend the term or restore revoked permission
on retry. Reject message wakes, commands, renewal and changes of purpose, including during a rolling upgrade.

Retire a direct grant only on proof from exo about that exact pairing or explicit revocation.
An expired review, a timeout or an omitted status cannot establish that exo abandoned a grant.
Retain accepted grants, including paused ones. Keep the original audit history. Reuse a slot after
retirement without affecting other approvals or hosted imports in the same session.

Drop the final response and recover the accepted grant. Abandon a second approval and verify that
its slot becomes available again. Repeat the retirement and try another grant's credential.
Change the program after review. Retry after a lost response and after revocation. Check that neither credential
can exercise the other's permission or deliver a message. Inspect the browser response for the credential.

## Only explicit owner consent permits a sealed exo run to spend or use its vault credential. {#sealed-exo-runs}

Derived from the [worked run exchange](../../docs/notifications.md#start-a-sealed-exo-run) and the
[sealed run check](../../packages/node/smoke/src/compute/verify-exo-run.ts).

## A sealed run binds one request to one session and fixed limits for that occurrence. {#sealed-run-limits}

Derived from the [run exchange](../../docs/notifications.md#start-and-replay) and
[run store](../../packages/worker/managed-store/src/store/managed/exo-runs.ts).

Bind the occurrence to the workspace, grant, consent revision and request. Replay the same session only for
a matching request under current consent. Record cancellation even before a start arrives. A cancelled occurrence
cannot start or replay. Preserve earlier receipts without inferring permission to resume work.

Set the session budget to at most 50 US cents and the deadline to at most ten minutes after admission. Cover
active time through the deadline and pending provider requests alongside confirmed costs. Preserve unconfirmed
reservations. Check the session and workspace limits when reserving and dispatching. Recheck current consent,
grant, cancellation and deadline at both steps and before releasing the bearer.

Allow time for exo to verify a start receipt before the first tool discovery succeeds. Only a sealed run may
retry that initial authorization failure. Once the host records a successful `runs_finish` or a successful
sealed exo tool result with `_meta["exo.systems/run-finished"]` set to true, it must never dispatch a further
model request for that session, including after restart.

Change the prompt on retry. Cancel before admission and during a session. Verify that neither a delayed start
nor a lost interrupt permits more work. Try increasing the session budget, passing the deadline or reserving
against an unconfirmed charge. Verify that the next unaffordable call never reaches the provider.

## A personal MCP read requires its owner's current consent and leaves no durable content. {#personal-consent}

Derived from the [personal connection flow](../../docs/console.md#read-from-a-personal-connection) and
[transient read checks](../../packages/worker/runtime/testing/personal-mcp.ts).

## Only a tested revision of the authorized agent’s program can run live. {#program-authority}

Derived from the [owner workflow](../../docs/programs.md) and the
[revision check](../../packages/worker/managed-store/testing/program-revisions.ts).

Bind program history to the workspace, agent and name. Require the agent creator to retain workspace ownership.
Compare the expected Git parent on save. Verify source against its recorded digest. A draft advances the head
without changing the active revision. Require a successful test of the exact revision against a supplied expected
JSON result before activation. Keep private data and credentials out of source and test cases.

Reject a stale parent or foreign revision. Neither a wrong answer nor a historical test without an expected answer
qualifies a revision for activation. Verify that the owner can restore an earlier tested revision.

## Only a direct owner turn in a dedicated session may authorize the agent to edit one named program. {#program-editing}

Derived from the [authoring workflow](../../docs/programs.md#let-an-agent-edit) and the
[admission checks](../../packages/worker/runtime/testing/managed-admission.ts).

Require the owner to grant the session access explicitly. The owner must have created both the agent and session.
Keep other tools, MCP servers, callable agents, scheduled work, wakes and imports out of that session. At dispatch,
require the same owner message on the main conversation with no other input pending. Recheck permission at each
operation. Activation needs separate permission and the tested head. Authoring grants no execution access.

Try a delegated turn, a second pending message, the wrong program and revocation during a turn. Verify that
edit-only access cannot activate a revision and replacing the head invalidates a pending activation.

## Live execution requires the owner's permission for the program and a current grant. {#program-execution}

Derived from the [execution grant](../../docs/programs.md#approve-execution) and the
[invocation store](../../packages/worker/managed-store/src/store/managed/program-invocations.ts).

Require the Personal workspace owner who created the agent and session to bind the named, active, tested
program to a dedicated grant or a message grant they issued. Exclude commands and all hosted import sessions. Recheck current access at
admission, completion and replay. Shared workspaces may author and test programs without live access.
Disabling the program blocks execution without erasing history.

Bind each live run ID within a workspace to its grant, agent, name, tested revision and input digest. Recover a
successful result from its encrypted receipt. An interrupted calculation may repeat under the original pin. Concurrent
completions must agree on one stored result.

Try a shared workspace, a wake without permission, a changed input or name and a revoked grant. Replay after
activation of another revision and renewal of the same grant. Verify that only the current credential recovers
the original result.

## Program execution exposes only bounded JSON to an isolated function. {#program-isolation}

Derived from the [program loader](../../packages/worker/server/src/programs/loader.ts) and the
[isolation checks](../../packages/worker/server/testing/program-isolation.ts).

Isolate module initialization and invocation from host bindings, credentials, network access and prior
invocations. Bound source, input, CPU, elapsed time and output. Keep arguments and results out of diagnostics
and run listings. Try a top-level outbound request, a persistent global, oversized output and an exception carrying
input text. Check that none escapes the invocation.
