---
id: console-boundaries
kind: boundary
owner: mechane
governs:
  - "packages/browser/**"
  - "packages/worker/server/**"
  - "packages/worker/runtime/src/managed/{session-view,session-event-view}.ts"
  - "packages/node/distribution/**"
  - "packages/node/stack/**"
  - "infrastructure/**"
---

# Console boundaries

Keep the console an ordinary API client with admitted data, independently addressed agent sessions, and one release.

### Rules

Keep component and hook state, subscriptions, transitions and cleanup with the interaction owner (069). Use the
shared notification API for application outcomes (133). Extend those scopes before introducing either responsibility
in another browser package.

The Console ships at `/console` in the same release as the application Worker. Use the official SDK through
`/console-api/v1` for the signed-in viewer's Managed Agents operations. External clients use `/v1`.
Keep private diagnostics and workspace repair behind operator authorization. Both API gateways dispatch
the same Managed Agents operations and apply their own admission policy. API misses return API errors.

`console` owns routes, application composition, drafts, and the Storybook runner. `console-data` owns admission,
requests, canonical records, page membership, and acknowledged commands. `console-cache` owns native persistence
composition and the file lifecycle under [contract 119](../119-console-cache-lifecycle/CONTRACT.md).
`console-views` owns resource presentation and domain formatting. `@mechane-ai/elements` owns shared visual roles,
accessible controls, generic data presentation, layouts, and charts behind its declared public entry points. Browser packages import only shared or lower browser packages. No browser package imports Worker, Node,
private Factory, or installation credentials.

The shared client validates wire data. Within one admitted installation, principal, and workspace, each record kind
has one canonical TanStack DB collection. A record key includes its resource owner when its identifier is only locally
unique. Pages hold ordered record identities and continuation metadata separately from canonical record values.
Receiving a newer record updates its readers without silently changing the membership of a page they are reading.
One loaded page or the union of loaded pages never establishes an exhaustive dataset.

Use each tab's native TanStack Query observers for demanded API reads, polling, focus refresh, errors, and manual retries.
Keep the successful result of a canonical record read a completion scalar. Canonical records and exact page receipts belong only to TanStack DB;
the native browser coordinator replicates those collections, not a tab's network-request state.
Keep temporary transport recovery in `console-data/src/read-recovery.ts`, beneath those read lifecycles. Only
catalog-declared operator GET operations may recover explicit 502, 503, or 504 responses or
failed network exchanges. Allow at most two additional attempts, with 1-second and 3-second minimum waits, within the
original 40-second read deadline. Honor a valid Retry-After deadline; fail when it is invalid or cannot fit the remaining
budget. The shared client preserves bounded retry metadata without implementing retries. Keep Query's automatic retries
disabled so transport budgets cannot multiply. Abort interrupts both waits and attempts. Never retry authentication,
validation, successful-response decoding, or writes through this policy. Preserve the pending
read or admitted warm content during recovery, and expose a real error with manual recovery when the budget ends.
Use entity and page reads whose server API supplies the required bounds. Preserve
the server's cursor, ordering, and coverage meaning. The managed session view supplies session and thread state.
The session event view scopes each event page to its session and selected thread. Keep coverage limits explicit.
For historical traces with an unpaged dispatch collection, merge the selected activation into its canonical
collection and keep the remaining evidence in one document. Never infer permission to download another resource's
history eagerly or build a custom synchronization engine.
Server reads are on demand. Canonical record and receipt tables restore their retained local rows eagerly
within contract 119's per-scope age and size limits; this local hydration is not a claim that every SQLite read uses a
bounded subset or that the cache holds complete server history.

Hold a native Web Lock for each exact request from its HTTP fetch through receipt publication. Scope the lock to the
cache generation and request identity. This orders unversioned snapshots of the same request across tabs; unrelated
requests remain parallel. Canonical updates use contract 119's shared write admission before evaluating domain guards.

Authentication-session or workspace changes cancel pending reads and dispose the prior runtime. Persistent copies become available
only through contract 119's fresh admission gate for each runtime. `console-data` owns that gate for workspace returns
and cache recovery as well as initial entry; a retained application session cannot authorize a replacement runtime.
Within one runtime, returning to a page reuses its canonical records and native collection instances. Releasing a page
removes only its own read subscription; it does not clear another page's canonical records or query.
On browser page suspension, dispose the data runtime. A Back/Forward cache restoration creates a newly admitted runtime
for the current route and cursors. Keep drafts and navigation preferences outside that lifetime.

Settle commands from the server acknowledgement. Keep drafts outside of replaceable storage. Clear only the
submitted text for the acknowledged session and preserve edits made while a send was pending. After an uncertain
write, expose its error and retain the draft; automatic recovery must never repeat a session event.

Read the authorized session's typed public events. Present a history page in the documented order, then reconcile
live session/thread events by stable event ID. Open the stream before fetching history on reconnect. Treat transient
deltas as presentation updates. Native provider progress and internal context require their own authorized trace view.

Treat each new resource screen, picker, and report as a canonical record consumer. Add its protocol-backed row to
`console-data/src/managed-records.ts`, native table to `collections.ts`, and bounded request to `requests.ts` and
`managed-reads.ts`. Compose its view through the shared hooks in `console/src/reads.ts`, preserving exact receipt membership,
readiness, refresh errors, and owner disposal. React state holds cursor inputs and interaction state, never fetched
record pages. History and run diagnostics retain their originating session identity.
Declare each read's table dependencies and cardinality once in `read-ready.ts`. Derive native hydration, subscriptions,
and row coverage from that declaration. Check the selected agent, session and resource version before admitting rows.
Use `ResourceState` and `ResourceView` for ordinary read presentation. A background refresh cannot replace usable content
with initial placeholders; access loss and failed required storage keep their existing revocation and recovery owners.

Data diagnostics derive aggregate counts from the native request owner. Show them on explicit inspection in Settings.
Exclude record values, request keys, credentials, and raw failure payloads from diagnostic presentation.

Keep external sharing consent previews and owner grant listings in the admitted tab query lifecycle.
Keep token and workspace admission, session/thread event pages, the current status event, and the agent's private
execution slot outside persistent record collections. Apply the same tab-only boundary to owner-authorized archived
publications, including historical cards. The data owner holds demanded history and slot responses in
tab-owned Query observers. Stream reconnection, polling, and manual retry reconcile the exact authorized scope.
Authenticated media loads its bytes on demand; its metadata follows the canonical record path.

Give each session a shareable URL. Scope drafts and submissions by principal, workspace, agent, session and
thread. Open an event in its owning session. Rendering a different session or thread issues reads only. Show
`Working now` only for the authorized session holding the execution slot. Show `Waiting for agent` only for
sessions explicitly returned in the scheduler's bounded queue. A missing execution or queue observation leaves the
public session lifecycle intact. Hide protected values after revocation, including in other open tabs.
Losing a replaceable cache connection cancels its reads and preserves the admitted user's drafts.

Browser sessions use the existing HttpOnly, same-site cookie. Unsafe cookie-authenticated API requests require the
installation's exact Origin. Explicit bearer credentials never fall back to cookies. Authorization always resolves the
current principal and workspace membership on the server. Signing out revokes the server session.

Model replies and tool output are untrusted text. Render them as text or through a deliberate safe renderer. Never
embed secret values, raw credential-bearing tool arguments, or private runtime configuration in traces or browser assets.
Render the protocol's safe tool inspection fields without reconstructing arguments from model messages. Distinguish
SDK tool completion from the command's recorded process outcome: a completed tool with exit code 127 is a failed
command. Keep command and output in one expandable trace item with copy controls and recorded duration. Missing
evidence, empty output, and truncated output remain distinct. Unknown tools retain their available execution metadata.
Show a recorded shell refusal reason from the runtime's bounded messages. Keep provider errors and raw inputs out of
this field. Leave the reason absent in historical records that did not retain it.

Trace intervals name their measured boundaries. Reservation-to-settlement time is not provider inference time;
missing usage is unknown, never zero. Query a bounded page of events for the selected session or thread. Include
the original input receipts when inspecting a recorded turn. Never infer its events by filtering unrelated activity.

An activation overview shows recorded execution outcomes and explicit communication evidence. Quiet completion has
no implied reply. Historical reply excerpts remain reachable by their exact event sequence. A notification receipt
confirms acceptance; associate processing only through recorded mailbox and activation evidence, never one-run-per-input
assumptions. A cancellation receipt precedes the recorded terminal outcome.

Record links reopen the selected workspace, agent, session, thread, request or event. Returning through browser history
restores the originating page, its focused record, and the position in its actual scrolling region. Inspection occupies a
full page and temporarily hides workspace navigation without changing the saved sidebar preference. Preserve the
reader's history offset after asynchronous content mounts. The navigation owner derives scroll-region identities from
the admitted data scope and resource. Different agents, sessions and traces must not share a region identity. Preserve
the session draft while reading other sessions and owner diagnostics. Direct links must provide a return to the owning
session even without an originating history entry. Refreshing activity preserves the rows being read until the reader
requests the newer page.
The public entry contains no private snapshot. A transient read failure may retain the last authorized result; access
loss and removal clear it. A revision conflict preserves edited fields and accepts concurrent changes to untouched fields.

Separate workspace navigation from pinned and recently opened agents. Recent shortcuts follow explicit visits, not
the order of a bounded agent-list page. Keep browser-local shortcuts and appearance preferences scoped to the principal
and workspace. Shortcut and appearance storage contains identifiers and presentation choices; protected record copies
belong only to the admitted cache in contract 119. Resolve shortcut records
through the normal authorized reads; prune confirmed unavailable records without treating a transient failure or
absence from one list page as removal.

Identify personal and shared workspaces from the server's explicit `kind`, never their list position. An explicit
workspace URL wins over a remembered valid choice. Without either, open a single shared workspace before the personal
workspace; offer a chooser when several shared workspaces exist. Keep the Personal label correct when the server
changes workspace ordering.

Compose every screen with the shared frame and toolbar. The frame owns presentation state for the sidebar and mobile
drawer; screens own their resource operations and toolbar actions. Keep lists flush with the content edges and use
the shared detail container for resource details and forms. Keep shell measurements with the mechane elements layout family
and shared colors and typography with foundations. The shell owns outer separators; child actions own only their internal dividers.
Navigation controls expose their names in collapsed and mobile states. Storybook examples use the same frame and
presentation components as the application. Generic component requirements belong to contracts 065–075, 114 and 140.

Local and hosted services serve the same verified asset inventory. The installation manifest binds the console and
server digests; failed or incomplete asset publication must not activate a new service. Public source includes every browser
package, its development tools, and dependency notices.
The build collects notices from its main application and nested Worker bundles into the shipped license asset.
Retained native WASM legal notices join that asset, and missing required text fails the build. The Node-only build
helper belongs to the exact configuration owner in contract 101, outside application imports.

### Local adaptations

The browser lane uses ordinary React and Promise conventions. Conditional JSX, nullish values, namespace imports
required by StyleX, conventional UI identifiers, callback arguments, and inferred framework return types are allowed.
Component names, typed props, and Storybook states document ordinary presentation exports; comments explain non-obvious behavior. Module augmentation keeps the interfaces required by the router. Components still have typed props; shared transport schemas, strict TypeScript, dependency boundaries, linting, and
accessibility checks apply. Backend Effect and storage rules retain their existing scope.

A browser React subscription may initialize one local boolean guard and set it false from its cleanup callback to
invalidate asynchronous completion notifications. This replaces contract 015's loop-only reassignment baseline for
that subscription-lifetime guard. Keep the guard
with its subscription and cleanup; this allowance does not cover counters, branch-selected values, or module state.

Only `console-data/src/api.ts` runs shared Effects and translates their typed failures to rejected Promises.
Presentation code does not introduce a second error transport. The pinned Console Vite plugins generate the TanStack
route map. Both typecheck tasks depend on `routes:generate`, which resolves that configuration without bundling.
The generated map is ignored by authored-source checks and consumed by the browser typecheck and build.
The runtime and query owner in `console-data/src/console-data.ts` uses native async callbacks. It may catch a rejected
read to clear data after access loss or removal, then rethrow the failure so TanStack retains its error state.
It also owns bounded disposal and recovery from failed local persistence. Its native read readiness operation in
`console-data/src/read-ready.ts` may catch a rejected read, repair, or cancellation to release its subscriptions,
report local failures, and preserve the original failure. Revocation stays with the runtime owner.
The canonical writer in `console-data/src/collections.ts` may catch a failed native write to retire its uncertain
generation before releasing write admission, then preserve the failure for its caller.
`console-data/src/managed-commands.ts` may catch a post-acknowledgement local failure to record degradation while returning
the acknowledged result.
These exceptions permit neither running Effects outside the API adapter nor treating a failed server command as a success.

The admission invalidation broadcast in `console-data/src/console-data.ts` permits one
`unicorn/require-post-message-target-origin` site suppression: `BroadcastChannel.postMessage` has no target-origin
argument and its channel is already origin-scoped. Its decoded payload identifies the principal and affected resource
scope. It carries access invalidation, never replicated records or Query state.

The route owns page loading identity, `resource.tsx` owns read-state presentation, and mechane elements owns the visibility
clock and reveal. Coordinate the reads needed for the current heading, actions, and primary content at the application
owner. Independent activity and auxiliary reads do not gate that view. Use contract 071's required placeholder and
shared timing policy throughout startup, page entry, and resource navigation; a screen does not invent another loader.
Loading identity is not a React key for the page's ready children. Same-owner refresh and presentation changes retain
mounted content; a real principal, workspace, or resource change still clears the prior owner's protected state.

Apply the same navigation policy to links and programmatic navigation. Capture the reader's origin when opening
session evidence. Preserve the gallery's position when opening an artifact. Within a trace, changing its request,
event or subview preserves the origin and replaces the current entry. Modified clicks and links targeting another
tab retain native link behavior without changing the current reader's history state.

Selecting a model request makes its evidence reachable without scrolling past the entire request collection. Keep the
selected record's identity separate from its position in a bounded page. Historical event provenance links to the
original execution and never substitutes the latest one. Public navigation presents agents, sessions, conversations
and session evidence. Keep historical run diagnostics and environment maintenance outside public navigation.
Memory and progress are ordinary durable files, not separate runtime CRUD screens.

Show trace-wide evidence limits beside the trace summary across all subviews. A complete-looking overview must not
hide unavailable or truncated evidence in a different tab. Use recorded endpoints for tool duration; an absent endpoint
does not become a zero-duration step.

### Evidence

Run `mise -C workspaces/core run smoke -- sessionEventsReplayWithinTheirWorkspace` from the factory root. Check
that session replay recovers filtered and paginated events across process restart, preserves the scoped transcript
and avoids repeating side effects. Run `mise -C workspaces/core run smoke:console` for session draft isolation and
the browser's retained-record refresh cases.

Inspect a successful command, a nonzero exit, a pending command, truncated output, and a historical call without a safe
command snapshot. Verify the process outcome, command and output remain readable at narrow widths, copy the displayed
evidence accurately, and keep unavailable evidence explicit. Check that the trace-wide omission notice remains visible.

Return temporary unavailable responses before a successful domain read and public conversation history read. Verify one pending
lifecycle, retained warm content, the bounded attempt count, and no write resubmission. Exercise Retry-After
seconds and dates, an invalid or excessive deadline, permanent unavailability, auth rejection, an invalid successful
response, and owner cancellation during backoff. Exhaustion exposes an actionable error; cancellation sends no later
attempt and admits no late content. Keep these fault probes within the existing browser qualification owner.

When presenting installed computer diagnostics, observe exact process handles without waking a machine or extending
its lease. Load logs for the selected handle, preserve terminal output, and retain keyboard focus when Stop removes
its own control.
Evidence opens in a full-page viewer. Preserve the originating page, row and scroll position when returning. A direct
link to an installed capture identifies its public workspace, agent, session and artifact. It returns to the session's
capture list and conversation. Archived captures return to their recorded run. A signed-in viewer with access to the
session can open recorded screenshots and video. Read and stream media under the same authority as the resource,
including native video range requests. Exercise `consoleOpensSessionEvidence` against the built application and guest.
Pending and ready media share one frame. Canonical evidence metadata belongs to the domain data owner. Public conversation
history lives in the admitted tab's Query observer. Keep media bytes and transcript content out of persistent collections.

Check browser and backend types, the production console build, package boundaries, and local runtime scenarios. Use a
real browser against the packaged service to verify sign-in/out, workspace isolation, a completed turn, trace
navigation, isolated session events and rejected cross-origin writes. Verify the hosted Worker and guest release identities and an empty subsequent
OpenTofu plan before declaring an installation upgraded.

Review a new feature from API demand through its canonical table, exact receipt, live projection, and presentation.
Verify successful empty results, warm reload, failed refresh with retained content, and access loss. For paginated
pickers, load another page without dropping earlier choices; reopening must use the normal read lifecycle. The import
boundary prevents screens from owning Query observers, but does not prove every displayed value's provenance.

Open session evidence from a scrolled conversation and a capture from a later list page. Use browser Back and the
viewer's return control. Check row focus, scroll position, draft text, and the sidebar preference.
Open the same URL in a new tab.
Switch principal or workspace and confirm shortcuts and appearance choices stay within their owner. Exercise a
shortcut outside the first agent page, a rejected access read, and a transient read failure.

Within an authorized historical trace, select requests and original reply events through both links and controls.
Return once to the originating view. Repeat with a modified click and a new-tab link. Open an earlier activity event
and its recorded run.
With a long request collection, select its last row at desktop and narrow widths. Confirm
the selected evidence is reachable, focus can return to its control, and supplied trace limits remain visible on every tab.

Delay startup, the selected view's primary read, and an auxiliary read independently. Confirm the neutral shell stays
stable, primary content reveals together, and auxiliary state cannot block it. Repeat from cached content and through
a failed same-view refresh. Loading must not reset a draft, selection, originating history entry, or scrolling region.

Open overlapping pages and the same record through a detail read. Change that record and confirm that all readers
receive its canonical value while a held page keeps its ordered membership. Advance the page only through its declared
refresh or pagination action. Fail refresh and persistence after an acknowledged command, then replace the data runtime.
Confirm that the outcome, a later draft, and an uncertain submission's request identity retain their application owner.
Repeat recovery after a persisted Back/Forward cache restoration from a different route. Confirm current-page reads,
drafts, focus, scroll position, and browser-local preferences survive while admission is checked again.
During local cache recovery, retain public conversation history and refresh through the admitted replacement owner
without reissuing input. Reject fresh admission and switch scopes separately; both must clear the old conversation
and prevent late callbacks from restoring its content.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `console-build-owner` (113): enforced: Import Console build helpers only from its build configuration, such as `worker-licenses.ts` in `vite.config.ts`
- dependency-cruiser `console-api-owner` (113): enforced: Import the Console data owner for browser requests, such as `@mechane/console-data`
- dependency-cruiser `console-query-owner` (113): enforced: Keep Query observers and read-only diagnostics in the data owner; screens use admitted reads, such as `useMech`
- oxlint `unicorn/require-post-message-target-origin` (113): enforced, `"error"`

<!-- End of the generated block. -->

## The Console ships at the application Worker's Console route in the same release. {#console-route}

Derived from this contract’s Rules and Local adaptations.
