# Operate mechane

Keep one infrastructure declaration, state owner, and deployment writer per installation. Preserve the Worker identity,
Durable Object namespaces, checkpoint bucket, database, and encryption keys across application updates.

## Artifacts

Install qualified bytes from one immutable release. Keep the candidate directory intact beside its independently
selected qualification digest. The [distribution guide](../packages/node/distribution/README.md) defines its inventory
and the [provider](../infrastructure/provider/README.md) verifies it before cloud requests.

Release acceptance follows this sequence:

1. Run `mise -C workspaces/core run distribution:candidate -- CANDIDATE` from reviewed, clean public source. It builds
   once, runs static checks and the complete artifact catalog, and generates qualification reports. For existing built
   bytes, use `distribution:accept -- CANDIDATE ARTIFACTS_SHA256` without rebuilding.
2. Independently select the resulting `qualification.json` SHA-256 and run
   `mise -C workspaces/core run distribution:verify-qualified -- CANDIDATE QUALIFICATION_SHA256`.
3. Publish and install those exact bytes with every referenced file. Changed bytes or inputs require new acceptance.

Acceptance of existing bytes and verification do not rebuild or publish. Operators supply `qualification.path` and
`qualification.sha256` to the installation module. Child progress stays on standard error; final qualification JSON
stays on standard output. Cached development results do not replace candidate acceptance.

After authorized deployment, verify serving artifact identity, health, readiness, and actual Console assets. Qualify
changed hosted boundaries separately: celld cannot establish Cloudflare routing or containment. Integration changes
retain their actual delivery and human-approval receipts. Record observed identities and remaining limits with delivery
work rather than assembling another qualification path.

## Postgres rollout

Declare `rollout: 'rolling'` or `rollout: 'cutover'` on each new entry in the
[Postgres migrations](../packages/worker/control-store/src/store/schema.ts). Regenerate the migration lock with
`mise -C workspaces/core run locks`. The candidate reads the SQL checksums and rollout declarations from its compiled
migration command. The qualified installation manifest carries both the migration lock and the command's inventory.

A rolling migration must let the serving release continue reading and writing throughout the overlap. Before releasing
one, use the serving Worker artifact and the candidate migration command against a disposable Postgres database. Verify
existing records and a new write through authenticated routes after migration, while the same Worker still serves.
Record the serving revision, the candidate identity and the affected operations with release evidence. Include the
combined migration range when deployments can skip releases.

The hosted plan compares the serving and target migration histories and checks the entire intervening range. A cutover
or unclassified step requires the operator record below, even if an earlier deployment already applied that step and
left the old Worker serving. A rolling database change can still share a deployment with a guest change that needs its
own protection.

## Session engine restarts

Deploy the session and [agent slot](../packages/worker/agent-slot/README.md) together in one Worker. Both keep their
existing Durable Object namespaces. The session allocates a generation on engine open. The slot records it alongside
existing leases and queue entries. A mixed release rejects incompatible operations. If this happens, complete the
rollout of the matching Worker and verify the pending session under its original identity. Recover forward once the
Worker has registered a generation. Preserve generation and lease records. Never restore a writer that accepts
cancellation by holder alone. It cannot fence a stale caller.

## Guest image updates

On Cloudflare's Durable Object scheduling policy, a same-owner update selects the target digest at the next machine
start. Running guests keep the image they started with. An installation can rely on this rollout after observing a
physical guest loss and successful recovery on its hosted provider. A changed guest then deploys like any other release.
Full local acceptance exercises the recovery scenarios on a candidate's own bytes for a deliberate audit.

Let a busy legacy guest finish on its original image or request its normal checkpoint and stop. Use the installed work
[replacement request](../packages/shared/sandbox-wire/src/managed-work.ts) when an installation operator needs to
replace an eligible guest immediately. Specify the current session, allocation, physical machine, confirmed image
digest, and committed workspace generation. Refresh the current identity after a stale request. Keep the ordinary stop
path for a legacy guest or an active file-recovery operation. Recovery retains the session and starts its next
allocation from the committed files.

During a restore, a session wake and the scheduled sweep can both advance the same startup. Only the caller holding the
current claim schedules retries, for up to 20 seconds. A request already in flight can finish later. Check the machine,
workspace generation and saved part number before diagnosing a stalled transfer.

A guest that supports replay publishes a part only after verification. If the response is lost, the next attempt can
resume from the same cursor on that machine. An older guest can write a partial file. After an interrupted batch the
Worker rejects that restore and retains the committed snapshot for a fresh start. Before downgrading the Worker, finish
or retire any partial restore on an older guest. The previous Worker cannot detect an unconfirmed batch.

## Cutover

Use a forward-only cutover when an authorized change replaces an execution owner or narrows stored data. Preserve actual
history, pending input, credentials, workspace files, checkpoint failures, and uncertain receipts. An application-only
update does not require repeating a completed engine migration.

1. Fence affected admission and record current policy. Quiesce actors through authenticated maintenance controls, then
   reconcile in-flight effects under their existing identities.
2. Before physical guest replacement, complete the fresh file drain, provider retirement, and capacity release described
   under [stopping](#stopping). Keep required callbacks serving until retirement is confirmed.
3. Positively retire superseded writers before a narrowing migration. Preserve the database backup and required key
   versions. Run only the controlled database commands the actual schema requires, with separate migration authority.
4. Import history only when retained data needs conversion, recording its reviewed source digest and retirement
   evidence. Imported events remain evidence; they cannot replay effects, activate an agent, or clear maintenance holds.
5. Verify migrated and unchanged records through authenticated product reads. Preserve namespace, bucket, database, and
   resource identities. Restore exact saved policies deliberately and activate one execution owner.

If file recovery needs new application code, preserve the live guest and reservation while updating that owner; keep the
image unchanged until recovery and Stop complete. Recover forward after a narrowing. A retired execution binary is not a
code-only rollback, and an old committed head is not evidence that newer live writes survived.

## Stopping

Fence new execution before stopping a retained installation or performing a fenced cutover. Enumerate held capacity
owners through authenticated `GET /internal/sandbox-owners`. Request each environment's stop through
`POST /internal/sandboxes/WORKSPACE_ID/MECH_ID/stop` at its sandbox origin using the service credential.

Retain the returned `operation_id`. Passively inspect `GET /internal/sandboxes/WORKSPACE_ID/MECH_ID/stop/OPERATION_ID`
after a lost response or while waiting. The [receipt](../packages/shared/sandbox-wire/src/environment-state.ts)
distinguishes `requested`, `waiting_for_commands`, `checkpointing`, `stopping`, `completed`, and `failed`.

An accepted stop does not establish saved files or provider retirement. Require a fresh committed generation, completed
stop, matching capacity release, and reconciled provider inventory before changing the image. Verify restored files
after rollout. Keep the namespace and checkpoint bucket intact.

Follow the receipt's `recovery_action`: wait, repair the workspace, or explicitly retry stop. Passive reads do not retry
shutdown or repair files. Preserve live files and the previous committed generation after checkpoint failure. The
retained local supervisor leaves hosts available if draining fails or exceeds its deadline.

## Recovery

For a hosted guest exit, inspect container stderr as well as Worker errors. Cloudflare's
[observability API](https://developers.cloudflare.com/api/resources/workers/subresources/observability/) can query
retained container events over a bounded time range. Discover the available telemetry keys first; one installation's
container events used `$container.applicationId` to select the application. Worker logs alone may show only a failed
guest request and omit the process error that caused it.

For a Managed Agents session, inspect its event history and original tool call after an interruption. Confirm whether
the external operation completed before sending a result or another input. See
[session recovery](notifications.md#reconnect).

Workspace owners can inspect native records from before the cutover using their mechane key or Console sign-in. List the
workspace's saved mechs with `GET /api/operator/workspaces/WORKSPACE_ID/mechs`. Under each `MECH_ID`, read `turns`,
`history`, and `evidence` for recorded activity. Read `held-work` for unfinished admissions and `archived-completions`
for verified late receipts. Preserve the original IDs when reconciling them with external effects. Pending work in the
archive requires an operator decision. New agent input goes to a Managed Agents session.

Direct sandbox diagnostic executions create completion receipts even when no mech owns the execution. Prefer an isolated
fixture for diagnostics. When a direct execution is necessary, retain its intent and observed terminal outcome. Read
`GET /internal/sandboxes/WORKSPACE_ID/MECH_ID/completions/EXECUTION_ID` and compare the complete receipt with that
evidence. Send requests to the sandbox origin with the service credential. Acknowledge the exact matching receipt with
`POST /internal/sandboxes/WORKSPACE_ID/MECH_ID/completions` and retain the response. Keep the evidence private. Preserve
unknown receipts until their owner and outcome are established; an absent mech execution alone does not establish
ownership.

The model gateway reserves budget and rechecks policy before sending a request. Each managed session saves its pending
accounting operation locally. A lost database acknowledgement may hide a successful write. The gateway retries the same
ledger operation once. If the database remains unavailable, the next wake or session restart applies the saved receipt
before another model request, budget check or erasure. Keep the session storage and the original attempt ID together.

Check the original attempt before intervening. Confirmed usage settles once at the original rates. A reservation can be
released only while still unused or when the gateway recorded that it stopped before sending. A possible send without
confirmed usage counts against the budget even after its reporting deadline. Never repeat a paid request or completed
tool to recover missing output.

A confirmed budget refusal can resume when the cap changes. After an upgrade, an older interrupted turn without enough
evidence to rule out a previous send can stop unanswered. Check its model spans, ledger and external effects before
deciding whether to submit new work. Preserve a hold while the outcome is uncertain.

Preserve an unresolved environment-checkpoint requirement until its recovery succeeds. A terminal turn, older snapshot,
or healthy replacement cannot prove newer writes survived. Inspect retained recovery files before deciding whether any
loss is acceptable.

## Secrets and access

Keep migration credentials out of Worker bindings. Rotate deployment secrets through their installation references and
verify fresh use before revoking an overlapping old credential. Keep previous vault keys while retained ciphertexts or
backups require them.

Admit GitHub identities by stable numeric subject. Preserve at least one workspace owner and keep installation
administration separate from membership. Owners configure credentials and execution grants through authenticated APIs.
Revocation affects later authorization; it cannot undo an admitted external effect.
