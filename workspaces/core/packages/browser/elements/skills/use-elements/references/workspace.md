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

Place a working surface directly in `PageLayout`, `RecordPage.Body` or `WorkbenchScroll`. Use `ReadingColumn` for
centered prose or a form with a bounded line length. Keep a wide plot's horizontal scroll inside its figure. Compare
both outer edges of each section header and table to the working pane at each viewport width. An inspector or drawer can
be its own working pane.

Use `CollectionPage` from `/kits/research` when the full collection is in memory. It wires `PageLayout`, top-bar search
& filter controls (`/` and `⌘F`), `CollectionToolbar` filter chips, full-width `DataTable`, and an optional resizable
`Workbench` inspector in one component. With route navigation, the navigation row holds the collection controls. For
server paging, follow the `searchable-collection` recipe. Its controlled `DataTable` sends query and sort changes to the
data owner before paging.

Use `SegmentedControl` from `/forms` to switch between a few views; one item is always checked. Use `ToggleGroup` for
independent pressed choices. Both size to their content. Put either beside an Elements field and select, compare their
outer heights with a fine pointer and a coarse pointer, and check wrapping at phone width.

Use the shell's `railFooter.navigation` and `railFooter.menu` for persistent settings and account controls. Let the
shell space and position both groups. Put route tabs and their actions in `PageLayout.navigation`. Wrap each report
heading and its content in a sibling `PageSection` so scrolling advances the sticky heading while preserving the page
toolbar.

Give every table a query. Use local search and filter dimensions for complete finite data. Route remote search and
filters through the collection owner before the server takes a page. A table inside its collection's query frame reuses
the same controls. Record a specific reason for a static reference table or an unavailable capability.

Use `EventMonth` from `/forms/dates` for an event grid. Supply display labels per civil date and handle the selected day
in the caller. Use the grid across the working pane and show the selected day's actions and full agenda separately.
