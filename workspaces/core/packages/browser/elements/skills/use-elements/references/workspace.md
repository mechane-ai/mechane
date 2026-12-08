# Workspace layout

Mount one `AppShell` around the router outlet. `AppShell` locks the viewport at `100dvh` with an independent scrolling
`<main>` column so the rail and sidebar stay pinned without custom CSS. Put top-level areas in `rail`, swap `sidebar` to
show only the active area's pages, and put Settings/account controls in `railFooter`. On a phone use the shell's drawer
and its navigation callback. Put the workspace selector in `sidebarControls`. The shell aligns it with navigation rows
and hides it in icon-only navigation. For a custom internal route adapter, use `isCurrentPageClick` from `/navigation`
before intercepting an anchor activation. Leave modified clicks, downloads and other browsing contexts to the browser.

Place workspace-wide bottom controls in `AppShell.bottomBar`. The row takes its content's actual height, including the
bottom safe area. Nested pages fill the remaining space. Bottom toasts clear the row even when its height changes. For
DevTools, call `useDevToolsBar` once in the signed-in shell with an app-specific local storage key and pass
`isVisible ? <DevToolsBar /> : null` to the slot. The shortcut is Command–Option–Shift–Backslash. The bar uses the
toolbar height by default. Set `--mechane-devtools-bar-height` on the shell's ancestor to change its minimum height.

Compose `PageSection` directly inside `PageLayout`. The section heading and ordinary children span the pane. Place a
`DataTable` or `EventMonth` directly in the children. The table owns the space inside its cells. Use
`PageSection.summary` for an inset summary or wrap a form or prose block in `PageInset` where it belongs. The
`calendar-workspace` recipe shows the full-width month and a separate inset agenda.

Place a working surface directly in `PageLayout`, `RecordPage.Body` or `WorkbenchScroll`. Wrap `RecordPage.Body` in
`ReadingColumn` (or `PageInset` for full-width record layouts) so content is not flush against the pane edge. Use
`ReadingColumn` for centered prose or a form with a bounded line length. Keep a wide plot's horizontal scroll inside its
figure. Compare both outer edges of each section header and table to the working pane at each viewport width. `Drawer`
is strictly a left-edge navigation sheet (already composed by `AppShell` for phone navigation); right-edge slide-out
inspector drawers and list pop-out panels are forbidden.

Use `CollectionPage` from `/collections` for a pure full-width primary list, or `CollectionSection` under a page
heading. Separate dashboards (KPIs and charts) from full collection lists so each page owns one job. Search and filters
belong to the collection title row. The collection handles pending geometry, focus and query controls. The app supplies
the local or controlled query and links every row to a full-page `RecordPage` destination via `rowAction={{ href }}`.
Use `RecordPage.Header` (`meta`, `isLoading`, `hasDescription`) and `RecordPage.Layout` (`scrollRestorationId`,
`PageNavigationPlaceholder`) for zero-CLS cold loads. Use a dedicated `Workbench` only when the reader genuinely needs
simultaneous context, such as inspecting a trace while scrubbing its timeline.

Use `SegmentedControl` from `/forms` only to switch between a small fixed set of views (2–4 options); one item is always
checked. Never render unbounded entity lists (worlds, apps, tenants) as `SegmentedControl` pills in `PageLayout.actions`
— use `Combobox`, `CollectionFilters`, or `AppShell.sidebarControls` instead. Use `ToggleGroup` for independent pressed
choices. Both size to their content. Put either beside an Elements field and select, compare their outer heights with a
fine pointer and a coarse pointer, and check wrapping at phone width.

Use the shell's `railFooter.navigation` and `railFooter.menu` for persistent settings and account controls. Let the
shell space and position both groups. Put route tabs and their actions in `PageLayout.navigation`. Wrap each report
heading and its content in a sibling `PageSection` so scrolling advances the sticky heading while preserving the page
toolbar.

Give every table a query. Use local search and filter dimensions for complete finite data. Route remote search and
filters through the collection owner before the server takes a page. A table inside its collection's query frame reuses
the same controls. Record a specific reason for a static reference table or an unavailable capability.

Use `EventMonth` from `/forms/dates` for an event grid. Supply display labels per civil date and handle the selected day
in the caller. Use the grid across the working pane and show the selected day's actions and full agenda separately.
