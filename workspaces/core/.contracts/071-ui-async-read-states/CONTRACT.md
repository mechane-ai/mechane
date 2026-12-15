---
id: ui-async-read-states
kind: machine
owner: mechane
governs:
  - "packages/browser/console/src/**"
  - "packages/browser/console-views/src/**"
---

# UI async read states

Present pending, empty, failed, and refreshing reads truthfully, without false empties, flashing loaders, or displaced content.

### Rules

Present each read as exactly one of pending, failed, or ready, with refresh status attached to ready data.
Treat a result that has not arrived as pending, never as empty or zero.
Show an empty or not-found view only after a successful read establishes that result.
Treat an open connection or subscription as pending until its first snapshot arrives.
Show a failed initial read as an actionable failure with a retry, never as an empty result.

Keep usable results visible while the same resource refreshes or reconnects for the same viewer.
Keep live refreshes visually quiet without manual Refresh buttons, and show any refresh failure with its retry beside the retained results.
Preserve focus and scroll position through pending, failed, and successful refreshes.
Show a newly selected resource as pending until its own result arrives, rather than keeping the previous resource's results on screen.

Delay placeholder visibility by one shared declared delay, so a fast read completes without a visible loader.
Do not impose a minimum loading duration or replay the loader on each refresh.
Render a result that is ready at mount, including a cached empty result, immediately and fully visible.
Reveal a view's heading, permission-dependent actions, and primary content together.

Reserve the space of pending content immediately, so its arrival does not move surrounding content.
Build placeholders from the same layout definitions as the loaded view for known headings, toolbars, columns, and control sizes.
Do not invent records, counts, or permissions to make a placeholder look complete.
Never mount a hidden form or editor only to measure it.
Show one loading indicator per region; nested regions must not stack fades or replace each other's loaders.

Hide decorative loading visuals from assistive technology and make them noninteractive.
Mark the pending region busy, and announce loading once, after the shared delay.
Do not let loading transitions move keyboard focus or delay failure or denial feedback.

### Checks

Hold a read pending beyond the shared delay, then release it, and confirm the placeholder appears only after the delay and the content does not shift surrounding layout.
Complete a read faster than the delay and confirm no loader appears.
Exercise a successful empty read, a failed initial read, a failed refresh after success, and a resource switch, and confirm each shows its own state.
Reopen a cached populated view and a cached empty view, and confirm both appear immediately at full visibility.
Compare held-pending and loaded views at the same viewport for heading, row, and control positions.
Inspect the pending region in the accessibility tree for its busy state and a single announcement.

### Local adaptations

`packages/browser/console/src/resource.tsx` projects reads into pending, failed, or ready presentation. It owns the
distinction between initial failure and stale retained data. Screens supply a required placeholder composition with
the loaded view's layout.

The Console's read projection includes native live-query health as well as server request status. A successful HTTP
refresh does not prove that a failed query has resumed. Keep its failure actionable until the native query recovers;
retry refreshes the admitted read and reloads failed queries through their public API. Keep usable rows, drafts, and
the failure explanation visible while that recovery is pending. Do not turn a terminal query failure into an endless
skeleton or rebuild the data runtime to recover one read.

Live reads refresh quietly in the background without manual Refresh, Reload, or Refetch buttons in page toolbars or
headers. Surface live/syncing/reconnecting/stale/offline subscription health through `Freshness` (`FreshnessState`),
which exposes `Retry` only when `stale` or `offline`. `ReadView` (and the `/unsafe` escape hatch `UnsafeAsyncRegion`)
keeps usable rows, drafts, and focus mounted during quiet refreshes, and renders a non-blocking stale-data failure banner
with inline `Retry` when a refresh fails over retained content. Use `mapReadState` and `combineReadStates` to derive or
pair reads without dropping pending or failure metadata. Only inline failure states — an initial failed read, a
stale-data failure banner or popover beside retained content, or pagination failure beside its controls — expose a
`Retry` action. A long list must not put the only recovery affordance above the reader's visible region.

Back page reads with a persistent client cache (`@tanstack/db` or `@tanstack/query-core` / `@tanstack/react-query`)
rather than ephemeral component-local `useState`/`useEffect` fetches so revisiting a route renders cached data on the
first frame with zero back-navigation skeleton flash. Verify route round-trips with `verifyNavigationNoFlash` /
`assertNoNavigationFlash` from `@mechane-ai/elements/verify` and enforce cache-backed reads statically with
`mechane-elements-check` (`mechane/no-ephemeral-page-fetch`).

Sidebar navigation label enrichment is the narrow exception to refresh-failure presentation: a transient refresh
failure may keep the usable native link and its last-known name without a separate error or retry control. An initial
failure shows an unavailable label. Denied or deleted records still clear the protected label and shortcut. This
exception does not apply to the opened record, activity, usage, or other result surfaces.

`@mechane-ai/elements` (owned in `mechane-ai/mechane-elements-factory` / `mechane-ai/elements`) owns loading visibility
and reveal motion and exposes the primary
`ReadView` / `ReadState<T>` (plus `mapReadState`, `combineReadStates`, and `Freshness`) API from
`@mechane-ai/elements/feedback`; domain placeholders live beside their owners (`WorkspacePagePlaceholder` in `/layout`,
`DataTablePlaceholder` and `DetailsPlaceholder` in `/collections`, `FieldPlaceholder` in `/feedback`,
`ConversationPlaceholder` and `PromptInputPlaceholder` in `/ai`, `ChartPlaceholder` in `/charts`, and
`MediaViewerPlaceholder` in `/content`); low-level primitives (`UnsafeAsyncRegion`, `UnsafeContentReveal`,
`UnsafeSkeleton`, `UnsafeSkeletonText`, `UnsafeSpinner`, `UnsafeButtonPlaceholder`, `UnsafeFieldPlaceholder`) live in
`@mechane-ai/elements/unsafe`. Use the shared `loading.delaySeconds`, `loading.placeholderMs`, and `loading.revealMs`
definitions. Reserve the pending layout immediately and keep its decoration invisible until the delay expires. A result
ends pending presentation as soon as it is available; neither the delay nor an unfinished placeholder fade imposes a
minimum dwell. Failed reads and action feedback appear immediately. Cached ready content starts fully visible.

`UnsafeAsyncRegion presentation="image"` (from `@mechane-ai/elements/unsafe`) is the image-loading exception.
Show its decorative placeholder immediately and reveal a newly ready image using `loading.imageRevealMs`. The delayed
loading announcement still follows the shared deadline. Ready-at-mount and failed images remain immediate, and reduced
motion disables the fade.

The Console route owns `LoadingScope` identity. Its initial page reads share one elapsed clock instead of restarting
the delay as each dependent read mounts. The application coordinates the heading, resource actions, and selected
view's primary content before their single reveal. Optional reads report their own state without delaying the primary
view or restarting its reveal. The neutral shell may reserve space before authorization, but must not imply records,
counts, or permissions that have not arrived.
Start known independent activity demand alongside the primary reads, instead of mounting its first request after the
page reveal. A warm primary view must still open immediately when that activity remains pending or fails.

Only `resource.tsx` and `entrance.tsx` import `ReadView` from `@mechane-ai/elements/feedback` (or `UnsafeAsyncRegion` /
`UnsafeContentReveal` from `@mechane-ai/elements/unsafe`) in the Console. Only `routes/__root.tsx` imports
`LoadingScope`. Screens and console-views compose static placeholders and consume the resource boundary; they do not add
their own loading clock, delay, or reveal. Use named feedback and unsafe imports so these owners remain explicit.

On a change of destination, remove the outgoing content and its actions from the changing region on the first
rendered frame. Count a different record or view selected through the URL as a new destination. Keep shared shell
controls mounted. Hold the destination module or first read pending, navigate by link and history, and inspect the
region before resolving it. Placeholder timing cannot prolong the previous destination.

The Console shell renders each workspace destination. Its route declarations describe paths, search and metadata.
Omit empty route components. TanStack Start splits even a component returning null into a module that blocks
navigation while it loads.

Changing loading identity resets pending presentation without keying or remounting ready children. Skeleton text
reserves inherited line boxes; tables and their placeholders share column layout definitions. Generic components do
not inspect document startup markers or router state. Keep the same view's content, viewport, and controls mounted
during refresh; loading visibility never owns the lifetime of a form or editor.

Contract 113 still owns clearing data after an access or workspace change. Retaining a result during a refresh never
authorizes showing data from another resource or viewer.

TypeScript checks the required placeholder and `ReadView`'s `ReadState<T>` (`pending` / `ready` / `failed`) prop union.
The registry checks Console loading imports, not rendered geometry or asynchronous behavior. In the packaged browser,
hold startup and dependent reads separately, then verify one delay and one primary reveal. Compare viewport and composer
bounds before and after ready; fail and recover a same-view refresh while preserving scroll, focus, and a draft.
Fail a first uncached mech or run read, allow a later server response to succeed, and recover through the visible retry.
Verify the native query becomes ready without a browser reload. Repeat a failed retry while another cached view stays
usable, then confirm cached populated and empty views still enter without a placeholder (and pass
`verifyNavigationNoFlash`).

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `console-loading-boundary` (071): enforced
- ast-grep `console-loading-boundary-typescript` (071): enforced
- ast-grep `console-loading-scope` (071): enforced
- ast-grep `console-loading-scope-typescript` (071): enforced

<!-- End of the generated block. -->

## A resource read has exactly one pending, failed, or ready state. {#read-outcomes}

Derived from this contract’s Rules and Local adaptations.

## A refresh keeps existing ready data mounted for the same authorized viewer and resource. {#refresh-continuity}

Derived from this contract’s Rules and Local adaptations.

## A failed native live query stays actionable until it recovers. {#live-query-recovery}

Derived from this contract’s Rules and Local adaptations.
