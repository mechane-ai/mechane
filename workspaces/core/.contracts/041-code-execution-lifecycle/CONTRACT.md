---
id: code-execution-lifecycle
kind: machine
owner: mechane
governs:
  - "**/*.ts"
---

# Execution, recovery and cleanup

### Rules

Assign concurrency, deadlines, cancellation and cleanup to explicit owners. Bound paid and external work across
nested calls. One retry owner per request may retry known transient failures within that budget. Never retry valid
unfavorable results.

Define repeatable steps. Persist intent and stable identity before external effects. Reject changed inputs under
that identity. Reconcile interruptions against original receipts. Automatically replay uncertainty only with
provider deduplication by identity. Otherwise reconcile externally or escalate. Reconcile and document residual
races when preconditions and effects cannot be atomic. Claim exactly-once only with proof.

Preserve completed results and visible failures on resume. Surface failed persistence. Clean up external resources
even on caller failure. Cleanup proves no rollback. Retain unreconciled effects. Derive outcomes and displays from
authoritative records, independently of progress and optional diagnostics. Log meaningful transitions and failures
once at boundaries with consistent IDs and bounded redacted details.

### Checks

Trace success, failure, and cancellation through the affected owner.
Check the total request budget, retained results, and resource cleanup, including delegated work.
For recovery changes, exercise the relevant interruption or restart path and inspect saved state.
Interrupt an external effect after its intent is recorded and before its outcome is confirmed, and confirm that
recovery reconciles it without applying the effect twice.
Submit a reused operation identity with different inputs and confirm that it is rejected.
Run the existing lifecycle tests; a passing type check does not establish recovery.

### Local adaptations

Pi owns MechObject tasks, inbox, compaction and recovery. Record immutable notifications and receipts through Pi
transactions. One actor alarm reconciles work, wakes and receipts under 124. No application process listener or
World worker. Close each request’s control-store client. Never hold PostgreSQL transactions or HTTP requests across
model or human decisions. Use SDK clocks for durable phases and public callbacks with owned cleanup. Keep Effect
scopes in CLI and build programs.

Return completed tool receipts on retry. Never issue a new command ID after timeout. Transport deadlines do not
decide outcomes. Persist cancellation without erasing unrelated admitted notifications. In
`server/src/control/deliver-changes.ts` the owned Promise race limits waiting for non-abortable RPC. Clear its timer
on every outcome. Redeliver idempotently under the original identity. No extra scheduler or unowned poller.

Sandbox owns machines, execution, checkpoints, stop and recovery bound to workspace and mech. Preserve execution and
checkpoint IDs across replacement. Terminate guest process groups at exit or timeout. Distinguish command completion
from committed checkpoints. Preserve the last head and live machine after save failure. Detached work has no
guarantee outside 127. Hosted startup blocks direct internet and registers egress before work. Apply network changes
through checkpointed replacement.

`stack/src/run-stack-program.ts` owns smoke, dev and retained stack lifetimes. Settle static failures before smoke
services. SIGINT and SIGTERM await startup ownership and idempotent cleanup before failure exit. Repeat signals
cannot bypass cleanup or start scenarios. The supervisor owns separate celld application and environment hosts,
compiler watch, Console Vite, database, fixtures and guest HTTPS gateway. Restart application independently. Drain
admitted guests by Stop receipt, observe retirement and capacity release, then close serving dependencies. Preserve
resources and recovery evidence on failed retained drain. Disposable fixtures may discard only their own resources.

Publish immutable artifacts before manifests. Preserve installed CLI on download or verification failure. Persist
eval submission identities before sending to avoid duplicate acceptance.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `typescript/no-floating-promises` (041): enforced, `"error"`
- oxlint's restricted members (EF-06): enforced in phase F3: `Effect.promise`
- oxlint's restricted members (EF-08): enforced in phase F3: `Effect.acquireUseRelease`, `Effect.addFinalizer`, `Effect.ensuring`, `Scope.make`
- oxlint's restricted members (EF-08): enforced in phase F3: `Scope.provide`
- oxlint's restricted members (EF-08): enforced in phase F3: `Scope.close`
- oxlint's restricted members (EF-09): enforced in phase A: `Effect.timeout`, `Effect.timeoutFail`, `Effect.repeat`
- oxlint `typescript/promise-function-async` (DO-03): enforced in phase F4, `["error",{"checkArrowFunctions":false}]`
- oxlint `typescript/return-await` (DO-03): enforced in phase D, `["error","always"]`
- oxlint `promise/avoid-new` (DO-03): enforced in phase D, `"error"`
- oxlint `promise/always-return` (DO-03): enforced in phase D, `["error",{"ignoreLastCallback":true}]`
- ast-grep `promise-chain` (DO-03): enforced in phase F4
- ast-grep `promise-building` (DO-05): enforced in phase F4
- ast-grep `fetch-signal` (EF-06): enforced in phase F3
- ast-grep `process-signal` (EF-11): enforced in phase F3
- ast-grep `all-concurrency` (EF-10): enforced in phase D
- ast-grep `all-options-concurrency` (EF-10): enforced in phase C1
- ast-grep `for-each-concurrency` (EF-10): enforced in phase D
- ast-grep `for-each-options-concurrency` (EF-10): enforced in phase D

<!-- End of the generated block. -->

## Each concurrent operation has explicit cancellation, deadline, and cleanup ownership. {#operation-lifecycle}

Derived from this contract’s Rules and Local adaptations.
