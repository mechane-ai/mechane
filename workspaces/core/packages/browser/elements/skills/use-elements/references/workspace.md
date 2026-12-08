# Workspace layout

## AppShell

Mount one `AppShell` around the router outlet. `AppShell` locks the viewport at `100dvh` with an independent scrolling
`<main>` column so the rail and sidebar stay pinned without custom CSS. Put top-level areas in `rail`, swap `sidebar` to
show only the active area's pages, and put Settings and account controls in `railFooter.navigation` and
`railFooter.menu`. On a phone, `AppShell` owns the left-edge navigation drawer and its navigation callback. Put the
workspace selector in `sidebarControls` so the shell aligns it with navigation rows and hides it in icon-only
navigation. For a custom internal route adapter, use `isCurrentPageClick` from `/navigation` before intercepting an
anchor activation; leave modified clicks, downloads and other browsing contexts to the browser.

Place workspace-wide bottom controls in `AppShell.bottomBar`. The row takes its content's actual height, including the
bottom safe area. Nested pages fill the remaining space, and bottom toasts clear the row even when its height changes.
For DevTools, call `useDevToolsBar` once in the signed-in shell with an app-specific local storage key and pass
`isVisible ? <DevToolsBar /> : null` to the slot. The shortcut is Command–Option–Shift–Backslash. Set
`--mechane-devtools-bar-height` on the shell's ancestor to change its minimum height.

## The 5 page archetypes

Every route inside `AppShell` uses one of five closed archetypes:

- **`CollectionPage` (`/collections`)** — A pure full-width primary list. Its title header owns search, filter controls,
  and an optional `action` (`PageAction`). Supply a `local` or `controlled` query and link every row to a full-page
  `RecordPage` via `rowAction={{ href }}`. Use `CollectionSection` when a searchable list sits inside a record or a
  `WorkspacePage` tab.
- **`RecordPage` (`/layout`)** — Full-page record detail with a back link, shareable URL, and built-in inset on
  `RecordPage.Body`. Use `RecordPage.View` for the standard flat record screen (back link, header, optional `metrics`,
  typed `action`, and `body: single | tabs (>= 2)`), or compose `RecordPage.Layout`, `RecordPage.Body`,
  `RecordPage.Content`, `RecordPage.Header` (`meta`, `isCompact`, `isLoading`, `hasDescription`), and `RecordPage.Aside`
  when a record needs a properties sidebar.
- **`WorkspacePage` (`/layout`)** — Primary shell for overviews, analytics, and multi-view destinations. Its `body`
  union caps each active view to **1–2 blocks**:
  - `{ kind: 'single', surface, bleed?: 'inset' | 'full' }` — one primary surface.
  - `{ kind: 'summary-and-surface', summary, surface, bleed?: 'inset' | 'full' }` — one inset summary strip above one
    primary surface.
  - `{ kind: 'tabs', label, tabs, selectedId?, defaultSelectedId?, onSelectTab? }` — `>= 2` tabs (pass `href` on every
    tab for route-backed `PageNavigation` tabs, or omit for local tabs), where each tab holds one `single` or
    `summary-and-surface` view.
- **`Workbench` (`/layout`)** — Dedicated split-pane surface strictly for simultaneous-context tasks, such as inspecting
  a span while scrubbing a trace timeline. Place scrollable content in `WorkbenchScroll` and fixed bottom controls in
  `WorkbenchFooter`. Right-edge slide-out drawers and list pop-out panels over collections are forbidden.
- **`FocusPage` (`/layout`)** — Centered single-column task page (`maxWidth: 360px`) for sign-in, onboarding, or
  standalone confirmations outside `AppShell`.

## Non-negotiable layout rules

- **No manual Refresh buttons.** Live reads update quietly; only inline failure states (`ReadView`, `EmptyState`, or a
  collection header failure popover) show `Retry`. `WorkspacePage` and `RecordPage.View` accept a typed `action`
  (`PageAction`: `'create' | 'navigate' | 'export' | 'action'`) and throw if the label is `Refresh`, `Reload`, or
  `Refetch`.
- **1–2 blocks per view.** Never stack three or more vertical sections on one screen. Put additional views in
  `WorkspacePage` `body={{ kind: 'tabs', ... }}` or separate sidebar routes.
- **Intrinsic geometry.** Never wrap tables, metrics, or charts in cards (`UnsafePanel`) or manual inset wrappers
  (`UnsafePageInset`). `CollectionPage` and `CollectionSection` span edge-to-edge (`bleed="full"`); `RecordPage.Body`
  applies standard page padding automatically; `WorkspacePage` applies `bleed="inset"` by default and `bleed="full"` for
  full-width tables or calendars. Use `ReadingColumn` only for centered prose or bounded-measure forms, and keep wide
  plots scrolling inside their own figure.
- **Escape hatch.** Removed low-level layout primitives (`UnsafePageLayout`, `UnsafePageSection`, `UnsafePageInset`,
  `UnsafeCollectionLayout`, `UnsafeToolbarAction`, `UnsafeDrawer`, `UnsafeTabs`) live in `@mechane-ai/elements/unsafe`
  and require a non-empty `reason` prop.

## Scope controls and calendars

Use `SegmentedControl` from `/forms` only to switch between a small fixed set of views (2–4 options); one item is always
checked. Never render unbounded entity lists (worlds, apps, tenants) as `SegmentedControl` pills in a page header — use
`Combobox`, `CollectionPage` filters, or `AppShell.sidebarControls` instead. Use `ToggleGroup` for independent pressed
choices. Both size to their content; compare their outer heights beside Elements fields and selects with fine and coarse
pointers, and check wrapping at phone width.

Use `EventMonth` from `/forms/dates` for an event grid inside a `WorkspacePage` with `bleed: 'full'`. Supply display
labels per civil date and handle the selected day in the caller, showing the selected day's actions and agenda
separately.
