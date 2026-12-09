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

Every route inside `AppShell` uses one of five closed archetypes (never nest page archetypes inside each other):

- **`CollectionPage` (`/collections`)** — A pure full-width primary list. Its title header owns search, filter controls,
  optional `back` navigation, `status`, `freshness`, bounded typed `action` / `actions` (1–3 `PageAction` items), and
  `selectionActions` when rows are selected. Pass `read` directly as `ReadState<ReadonlyArray<Row>>` (or
  `CollectionRead<Row>`), supply a `local` or `controlled` query, and link every row to a full-page `RecordPage.View`
  via `rowAction={{ href }}`. Use `CollectionSection` (with `layout="fill"` inside tabbed shells) when a searchable list
  sits inside a record or a `WorkspacePage` tab.
- **`RecordPage.View` (`/layout`)** — Sole primary full-page record detail archetype with a unified top breadcrumb
  toolbar (`backLabel / title`, compact `meta` for `Status` / `Badge` / `CopyValue` / `Timestamp`, `status`,
  `freshness`, bounded typed `action` / `actions`), shareable URL, and intrinsic bleed (`inset` | `full` | `reading`).
  Supports direct async `read: ReadState<Data>` + `placeholder` + `render`, optional `aside` properties column
  (`{ label?, content }`), and `body`:
  - `{ kind: 'single', content, bleed?: 'inset' | 'full' | 'reading' }` — single primary body (optionally with
    `description`, `metrics`, and `hero` media/replay surface).
  - `{ kind: 'tabs', label, items, selectedId?, defaultSelectedId?, onSelectTab? }` — `>= 2` unified full-width sticky
    top tabs (each item supports its own `bleed?: 'inset' | 'full' | 'reading'`).
  - `{ kind: 'route-tabs', label, tabs, selectedId, onNavigate?, outlet, bleed? }` — `>= 2` unified full-width sticky
    top router `<Outlet />` tabs.
  - **Zero content above tabs:** when `body.kind` is `'tabs'` or `'route-tabs'`, `description`, `metrics`, and `hero`
    are disallowed at the type level so tabs sit flush beneath the top breadcrumb toolbar. Put overview metrics or media
    inside the first tab. Any `CollectionSection` rendered inside a tab automatically hoists its search, filter, and
    action controls into the tab-bar actions slot and suppresses a redundant sub-header (override with `showHeader`).
  - Legacy compound parts (`Layout`, `Body`, `Content`, `Header`, `Aside`) live only in `@mechane-ai/elements/unsafe` as
    `UnsafeRecordPage`.
- **`WorkspacePage` (`/layout`)** — Primary shell for overviews, analytics, and multi-view destinations. Supports
  `breadcrumbs`, `scopeControl`, `status`, `freshness`, and bounded typed `action` / `actions` (1–3 `PageAction` items:
  `create | navigate | export | copy | menu | action | destructive`, where `destructive` opens a built-in
  `ConfirmDialog`). Use `WorkspacePagePlaceholder` for zero-CLS cold shells before routes resolve. Its `body` union caps
  each active view to **1–2 blocks**:
  - `{ kind: 'single', surface, bleed?: 'inset' | 'full' | 'reading' }` — one primary surface (`bleed="reading"` wraps
    in `ReadingColumn`).
  - `{ kind: 'summary-and-surface', summary, surface, bleed?: 'inset' | 'full' | 'reading' }` — one inset summary strip
    above one primary surface.
  - `{ kind: 'tabs', label, tabs, selectedId?, defaultSelectedId?, onSelectTab? }` — `>= 2` unified full-width sticky
    top tabs (pass `href` on every tab for route-backed `PageNavigation` tabs, or omit for local tabs), where each tab
    holds one `single` or `summary-and-surface` view and a hosted `CollectionSection` automatically hoists its controls
    into the tab bar.
  - `{ kind: 'route-tabs', label, tabs, selectedId, onNavigate?, outlet, bleed? }` — `>= 2` unified full-width sticky
    top route tabs wrapping a router `<Outlet />`.
- **`WorkbenchPage` / `Workbench` (`/layout`)** — Dedicated full-height split-pane surface strictly for
  simultaneous-context tasks, such as inspecting a span while scrubbing a trace timeline. Use `WorkbenchPage` for
  standard page toolbar chrome (`title`, optional `back`, `status`, `freshness`, typed `action` / `actions`). Place
  scrollable content in `WorkbenchScroll` (`bleed="full" | "inset"`) and fixed bottom controls in `WorkbenchFooter`.
  Right-edge slide-out drawers and list pop-out panels over collections are forbidden.
- **`FocusPage` (`/layout`)** — Centered single-column task page (`maxWidth: 360px`) for sign-in, onboarding, or
  standalone confirmations outside `AppShell`.

## Non-negotiable layout rules

- **No manual Refresh buttons.** Live reads update quietly; render live/syncing/reconnecting/stale/offline status with
  `Freshness` (`freshness` prop on page archetypes, exposing `Retry` only when `stale` or `offline`) and handle read
  failures inline in `ReadView`, `EmptyState`, or a collection header failure popover. `PageAction` enforces a
  compile-time `NonRefreshLabel` ban on `Refresh`, `Reload`, and `Refetch` in addition to runtime throws and AST checks.
- **1–2 blocks per view.** Never stack three or more vertical sections on one screen. Put additional views in
  `WorkspacePage` `body={{ kind: 'tabs' | 'route-tabs', ... }}` or separate sidebar routes.
- **Intrinsic geometry & zero card bloat.** Never wrap tables, metrics, or charts in bordered cards (`UnsafePanel`) or
  manual inset wrappers (`UnsafePageInset`). `CollectionPage` and `CollectionSection` span edge-to-edge
  (`bleed="full"`); `RecordPage.View` applies standard page padding automatically; `WorkspacePage` applies
  `bleed="inset"` by default for charts/grids, `bleed="full"` for tables/calendars, and `bleed="reading"` (or
  `ReadingColumn`) for prose and forms. Use `LinkCard` for flat destination cards and `ActionCallout` for inline
  attention/decision strips instead of `Panel`.
- **Overlay frame isolation.** `Dialog.Popup` and `Popover.Popup` reset `QueryFrameContext` automatically so tables or
  controls inside overlays never attach to an enclosing collection header.
- **Escape hatch.** Demoted low-level and compound primitives (`UnsafePageLayout`, `UnsafePageSection`,
  `UnsafePageInset`, `UnsafeRecordPage`, `UnsafeFigureGrid`, `UnsafeResizable`, `UnsafeViewStack`, `UnsafeContentTabs`,
  `UnsafeCollectionLayout`, `UnsafeToolbarAction`, `UnsafeDrawer`, `UnsafeTabs`) live in `@mechane-ai/elements/unsafe`
  and require a concrete `reason` prop (at least 10 characters).

## Scope controls and calendars

Use `SegmentedControl` from `/forms` only to switch between a small fixed set of views (2–4 options, never dynamic
`.map` lists); one item is always checked. Never render unbounded entity lists (worlds, apps, tenants) as
`SegmentedControl` pills in a page header — use `Combobox`, `SelectControl`, `CollectionPage` filters, `WorkspacePage`
`scopeControl`, or `AppShell.sidebarControls` instead. Use `ToggleGroup` for independent pressed choices. Both size to
their content; compare their outer heights beside Elements fields and selects with fine and coarse pointers, and check
wrapping at phone width.

Use `EventMonth` from `/forms/dates` for an event grid inside a `WorkspacePage` with `bleed: 'full'`. Supply display
labels per civil date and handle the selected day in the caller, showing the selected day's actions and agenda
separately.
