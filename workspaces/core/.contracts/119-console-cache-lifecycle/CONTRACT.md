---
id: console-cache-lifecycle
kind: machine
owner: mechane
governs:
  - "packages/browser/console-cache/**"
  - "packages/browser/console-data/**"
  - "packages/browser/console/src/**"
---

# Console cache lifecycle

Admit protected browser copies through the server and keep required persistence within one owned cache lifecycle.

### Rules

Include the admitted installation, principal, session and thread in every conversation-specific cache or query key.
Opening a second session on the same agent cannot reuse the first session's rows, cursor, draft or authority.

Treat the browser database as a replaceable copy of server records. Resolve the current principal and workspace
membership through the server before opening a protected persisted view for each data runtime. Workspace returns,
cache recovery, and Back/Forward cache restoration pass that same admission gate. A retained application session or
cached membership cannot grant fresh admission. Rejected or inconclusive admission exposes no protected copy.

Require native wa-sqlite persistence. Missing browser capabilities, denied storage, or failed initialization produce an
actionable error. Retry the same backend after fresh admission; do not select memory storage or another database.
Keep these responsibilities separate:

| Owner | Responsibility |
| --- | --- |
| TanStack Query in `console-data` | Each tab's demanded requests, polling, focus refresh, cancellation, errors, and retry. |
| TanStack DB in `console-data` | Validated canonical records and exact ordered page receipts. |
| Native browser persistence in `console-cache` | Worker, SQLite transactions, and cross-tab collection replication. |
| Cache lifecycle in `console-cache/src/store/storage.ts` | Scoped generations, retention, recovery, and cleanup. |

Use published APIs without dependency patches, private imports, a custom Worker bridge, or a second record replication
protocol. Console presentation imports neither the cache nor its persistence libraries. For persistent record reads, native Query results are completion scalars. Canonical collections own those records and exact page coverage.

Persist records in their schema-owned serializable form. Validate restored rows and page receipts as well as new writes.
Publish a receipt only after the native persistence API confirms its referenced canonical updates. A page is ready only
when its exact receipt and compatible referenced rows are present; an absent receipt never means an empty page.
Keep refresh timing in the tab's Query state. A persisted receipt describes ordered membership and pagination, so an
unchanged successful read must not manufacture a durable mutation just to record when the request completed.
Keep credentials, drafts, unsent commands and submission state outside this cache. Session and thread history, the
latest status event, private execution slot, and owner-only archived messages live in the admitted tab's Query
results under contract 113.
Invalidate those results when their resource or workspace admission ends. A format change replaces the derived
copies and preserves authoritative records and application drafts.

Admit canonical writes through one short native Web Lock per generation in `console-data/src/collections.ts`.
Under that lock, reload the touched tables through the public `forceReloadSubset({})`, evaluate domain guards against
the current rows, construct the mutation, and await native acceptance. Use this boundary for fetched records,
acknowledged command reconciliation, receipts, and purges. Keep HTTP waits outside the generation's write lock.
Failed native acceptance or an uncertain write fences and retires its generation before releasing the lock; never
replay that write.
Failure while opening, reading, or preparing a mutation before its first write closes only the affected connection.
It must not retire the shared generation or invalidate healthy peers. Track whether a mutation was actually attempted;
successful preparation alone does not make a write uncertain.
These locks order application decisions. Native TanStack remains the sole record replication owner, with no added queue
or cross-tab RPC protocol.

Bind each cache generation to the installation, principal, workspace, format, and the current server-admitted
operator privilege. On owner demotion or promotion, select a fresh generation under the scope's exclusive Web Lock
and fence peers still using the old privilege. Keep the validated pointer in browser storage. Give each generation a fresh
random 128-bit identity and its own OPFS directory. Keep rendered paths within the native VFS limit, including journal
suffixes. Never discover a usable generation by scanning old files.
Each open runtime holds a shared lifecycle lease for its generation. This lease only prevents physical deletion while
a Worker can use that directory; it does not order record updates.

Retire the durable pointer before replacing or deleting a failed generation. Notify and fence active peers so a retired
owner cannot accept new work or publish later completions. Delete only a retired generation for which an exclusive
lifecycle lease is immediately available. A delayed close or blocked deletion leaves a quarantined directory, never a
reusable cache. A failed metadata write is a visible storage failure, not permission to reuse a retired owner.

Unauthenticated or forbidden reads end the admitted scope and retire its generation. Confirmed removal fences affected
local reads and retained results before purging their canonical rows and receipts. Broadcast validated scope or resource
invalidation; each active peer fences its affected reads when it receives the notification, before its own purge.
The admission channel carries no records and has no peer-acknowledgment barrier.
Sign-out invalidates the active scope and active same-principal tabs. Inactive workspace files still require fresh
admission and obey retention; sign-out need not enumerate every closed workspace. Transient read failures may retain
the same admitted owner's last authorized result under contract 113.

Reuse a generation for at most 24 hours, enforcing expiry during open and active use. Limit its main SQLite database
to 64 MiB with the native page-count limit and validate the resulting page size and cap. This is not a bound on transient
journal bytes or the browser's total storage. Reject an oversized existing database before exposing it.
Canonical tables may restore retained local rows eagerly within this policy; server history is still read on demand.

Bound application waits for opening, persistent updates, and cleanup. The native opener owns startup cancellation;
its established database exposes graceful close but no forced-termination API. Keep a retiring generation's lease until
native close settles or page suspension terminates its Worker. A timeout fences the runtime and leaves its generation
unavailable to that runtime. Retire the shared generation only when the timeout leaves an attempted write uncertain.
Opening and write budgets must accommodate the native coordinator's supported startup and leader handoff.
After completed cleanup, allow one automatic local reopen through fresh server admission. A failed automatic attempt
exposes a manual retry; it cannot start a loop of replacement Workers. Reopening a connection reuses an eligible
generation. Explicit reset, revoked admission, expiry, incompatible format, and uncertain writes retire shared state.
Keep the failure stage visible so an open, read, preparation, write, or cleanup failure can be distinguished.
While replacement is pending or failed, session and resource revocations still fence every retained view, including
lists whose native cache has already closed. Cleanup cannot remove the application's ability to revoke those views.
For ordinary disposal, clean up native collections and their coordinator before closing the database. A terminal native
fault or timeout first fences the application owner, then promptly closes native resources; recovery cleans up the
remaining collections. Successful ordinary disposal may retain the generation. Reject completions from disposed owners.
Report failures independently of acknowledged server commands, which keep their result and request ID.

### Checks

Run the generated dependency boundaries and browser typecheck. Confirm that only the cache lifecycle composes native
browser persistence and that no product module imports the raw wa-sqlite driver. Inspect the required persistence type,
recovery path, and native API calls for memory branches, dependency patches, private entry points, or duplicate owners.

In a real browser against the packaged service, initialize all canonical tables concurrently, then reopen populated and
successful-empty pages while holding their network reads. Confirm exact receipt coverage reveals cached content.
Repeat with rejected admission, a principal or workspace switch, and an incompatible cache format. No protected content
may cross owners. Demote a workspace owner and open a fresh tab. The member must retain authorized managed sessions
and lose access to every cached operator record. Restore ownership and verify fresh admission before reading records.
Verify current-page reads and retained drafts after Back/Forward cache restoration.

Use two tabs for one generation. Check shared records and receipts, independent network error and retry state, polling,
command invalidation, and continued use after either tab closes. Release an older response after another tab accepts a
newer revision or terminal run state. Confirm canonical values do not regress and missing rows cannot become false empties.
Fail or delay the second tab's opening, read, and pre-mutation preparation separately. The first tab remains usable in
its original generation, and local recovery retains drafts and submission identities. Close the native leader and
verify its peer can continue. Fail the automatic reopen and confirm recovery stops at an actionable manual retry.
Revoke the session and remove listed resources after cleanup while replacement is pending or failed. Confirm all
retained and prospective owners observe the revocation and removed content disappears.
Repeat with a stale prepared mutation, overlapping unversioned snapshots, a purge, and a persistence failure while
another writer waits. Confirm guards run after the latest persisted rows load and an uncertain writer retires its
generation before admitting the next writer. Reopen the database to verify the accepted results persisted.

Exercise expiry, the page-count cap, denied storage, failed open, rejected persistence, and interrupted cleanup.
Race retirement with another tab's open. Confirm peers stop accepting work, the retired generation is never selected again, and
an active generation cannot be physically removed. Verify that cleanup failures remain visible and retries stay bounded.

Fail a refresh and persistence separately after a server acknowledgement. Confirm that the command stays acknowledged,
its controls do not repeat it, and persistent recovery retains a later draft and uncertain request identity.
Replace the data runtime while ready views remain mounted; check page membership, focus, scroll, and native observer
cleanup. Temporary qualification probes stay outside tracked source under the existing test-curation contract.

### Local adaptations

Evidence collections contain admitted canonical metadata and page membership. Installed captures use the same
workspace, agent, session and artifact for their list rows and detail. Revoking a capture removes its metadata
from the detail and every affected page. Revoking its session fences all of its captures. Media bytes and private viewer access
are fetched through the authenticated route; a cached URL or metadata record is not an authorization grant. Process
summaries use passive reads, and detailed logs load only for an explicitly selected handle.

Native async error handling is confined to `console-cache/src/store/storage.ts`. Its catches own storage health,
retirement, and cleanup. They neither run Effects nor hide failed server commands. Contract 046 permits forwarding the
native database's unchanged SQL and parameters solely for lifecycle checks. That guard fences only its own connection;
the canonical writer retires shared state when a mutation may have been attempted. Native SQL errors remain intact for
the adapter to handle. There is no cache type-assertion exception.

The release supplies the required browser headers and the same verified browser Worker and WASM inventory locally and in
production. An unavailable browser capability is an error; it does not activate another storage implementation.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `console-cache-persistence-owner` (119): enforced: Keep native persistence composition in the cache lifecycle, such as `console-cache/src/store/storage.ts`
- dependency-cruiser `console-cache-native-worker` (119): enforced: Use the native persistence API, such as `openBrowserWASQLiteOPFSDatabase`, instead of the raw wa-sqlite driver

<!-- End of the generated block. -->

## A conversation-specific cache key contains the installation, principal, session, and thread. {#cache-identity}

Derived from this contract’s Rules and Local adaptations.

## Revoked access clears protected retained conversation data. {#access-revocation}

Derived from this contract’s Rules and Local adaptations.
