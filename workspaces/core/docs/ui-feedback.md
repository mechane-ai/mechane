# Feedback and disclosure

Use `/overlays` for dialogs and anchored panels, `/feedback` for loading and outcomes, `/navigation` for location and
shortcuts, and `/content` for Trace. Core exports disclosure and Avatar; `/forms` owns SettingsRow and `/collections`
owns Timestamp. All paths belong to `@mechane-ai/elements`. Colocated stories document public parts and meaningful
states. They share the same compact typography, neutral borders and focus treatment as the Console.

Use `Menu` for commands and immediate choices. Its checkbox and radio items receive controlled values. Use
`SelectControl` or `Combobox` for form values (`UnsafeSelect` lives in `/unsafe` for rare compound select needs). A menu
link remains a link; command eligibility belongs to the application.

Use `Popover` for an anchored panel with explicit activation. `Preview` adds supplementary information to a link on
hover or focus. Essential information remains in the destination; use a popover when touch users need to inspect it
before acting. Use `ConfirmDialog` (with optional `requireTypedMatch`, `isPending`, and inline `error`) or `PageAction`
`kind: 'destructive'` for standard destructive confirmations, and `AlertDialog` when a custom confirmation body is
required. Keep the safe action first and retain the dialog with an inline error until the application acknowledges
success. These controls compose their triggers through `render`. Pass placement to the popup itself. UI SDK and the
shared overlay parts own positioning, dismissal, focus and portal placement.

Mount one `Toaster` from `/feedback` at the application root and call the supported mechane elements `toast` API for
outcomes. mechane elements owns plain-text payloads, one optional action and compact visual defaults. UI SDK owns
queueing, timers, swipe dismissal, live announcements and keyboard access. The toaster accepts `side` and `align` for
placement. Press Alt+T to focus the notification region. Send a notification to an isolated `Toaster` by passing its
`id` as the notification's `toasterId`. Use a stable notification ID for a resource's refresh failure and offer Retry.
Retain usable content and drafts, and dismiss owned notifications on recovery or navigation. A failed first read uses an
`EmptyState` with Retry instead of an empty result. Form validation and submit errors stay beside their form with
`Field.Error` or `FormStatus`. Give each failure one presentation owner rather than duplicating it across inline state
and a toast.

`Accordion` groups related disclosures; `Collapsible` owns a single optional region. Their controlled and default values
are mutually exclusive. They contain supplied content and do not fetch on opening. `Breadcrumb` describes location using
application-owned links. `Kbd` displays a declared shortcut and registers no listener.

`ReadView` (with `ReadState<T>`, `mapReadState`, and `combineReadStates` from `@mechane-ai/elements/feedback`) owns
loading presentation with explicit `pending`, `ready`, and `failed` states. It reserves its destination-specific
placeholder immediately, reveals it after two seconds, and fades ready content in over 80ms. Cached ready content and
failures appear immediately. Background refreshes stay quiet over retained content without manual Refresh buttons; use
`Freshness` in page headers (`live | syncing | reconnecting | stale(onRetry) | offline(onRetry)`), and back page reads
with a persistent client cache (`@tanstack/db` or `@tanstack/query-core`) so route revisits pass
`verifyNavigationNoFlash`. `LoadingScope` shares the initial clock by navigation identity without remounting ready
children; a retry starts a fresh delay. Timing is shared, and reduced motion removes fades.

Domain placeholders live beside their owners: `WorkspacePagePlaceholder` (`/layout`), `DataTablePlaceholder` and
`DetailsPlaceholder` (`/collections`), `FieldPlaceholder` (`/feedback`), `ConversationPlaceholder` and
`PromptInputPlaceholder` (`/ai`), `PageNavigationPlaceholder` (`/navigation`), `ChartPlaceholder` (`/charts`), and
`MediaViewerPlaceholder` (`/content`). Low-level primitives (`UnsafeAsyncRegion`, `UnsafeContentReveal`,
`UnsafeSkeleton`, `UnsafeSkeletonText`, `UnsafeSpinner`, `UnsafeButtonPlaceholder`, `UnsafeFieldPlaceholder`) live in
`@mechane-ai/elements/unsafe`. The boundary owns one delayed announcement, while its placeholders remain inert and
hidden from assistive technology. Keep usable content mounted during refreshes.

`Progress` describes task completion. `Meter` describes capacity or another bounded measurement. Both require a maximum,
a value and caller-formatted text. Null remains unavailable or indeterminate; zero remains zero. Unknown capacity has no
measurement geometry. UI SDK owns measurement semantics, and the supplied text owns visible and accessible formatting.

`Avatar` receives its accessible label, fallback and optional image. `SettingsRow` associates its label with the
supplied `controlId`; the application owns drafts and saving. `Timestamp` renders an ISO datetime and a supplied display
label. Format that label in the application with an explicit locale and time zone.

`Trace` renders supplied steps in order. Each item receives its ID, label, exact status text and optional detail. Supply
`selected` and `onSelect` together when selection affects the application. Nested groups record a relationship the
caller already knows. Trace infers no timing, execution, nesting or causal meaning. Use `Waterfall` for measured
intervals and a plain list for records without status evidence.

The source families are [overlays](https://github.com/mechane-ai/elements/blob/main/packages/overlays/src/popover.tsx),
[disclosure](https://github.com/mechane-ai/elements/blob/main/packages/core/src/disclosure.tsx),
[feedback](https://github.com/mechane-ai/elements/blob/main/packages/feedback/src/progress.tsx), and
[trace](https://github.com/mechane-ai/elements/blob/main/packages/content/src/trace.tsx). Storybook builds those same
implementations from synthetic inputs without application providers or live services.

Use `toast.error({ title: 'Could not save', id: 'save-record', action: { label: 'Retry', onClick: retry } })` for an
actionable outcome. The same object form applies to success, info and warning. Loading requires a stable ID; dismiss
with `toast.dismiss({ id })`. Ordinary notices dismiss after four seconds. Actionable and loading notifications persist,
and `shouldPersist: true` keeps another required notice available. Set `action.shouldDismiss` to false for a Retry
action that should stay visible until the resource recovers. Use `isExpanded` and `showCloseButton` on `Toaster` for the
region's presentation. Applications own updates and cleanup. There is no custom-markup or request-lifecycle API.
