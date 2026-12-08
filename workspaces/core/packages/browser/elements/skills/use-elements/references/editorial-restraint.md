# Editorial restraint & one task per page

## 1–2 blocks per view

Lead with the action the reader came to take. Cap every screen or active tab to **1–2 blocks**: one primary surface, or
one inset summary strip paired with one primary surface. When a destination needs more views, put them into
`WorkspacePage` `body={{ kind: 'tabs', ... }}` (`>= 2` tabs) or separate sidebar routes — never stack three or more
vertical sections down one scrolling page.

Separate dashboards (KPIs and charts in `WorkspacePage`) from full collection lists (`CollectionPage`) so each route has
one clear job. Full-page `RecordPage` drill-down is mandatory: link each record to its detail route via
`rowAction={{ href }}` so people can copy the address, open another tab, and return to their place. Right-edge slide-out
inspector drawers and list pop-out panels are forbidden. Reserve `Workbench` strictly for tasks that genuinely require
simultaneous context, such as inspecting a trace while scrubbing its timeline.

Give an overview one representation of its records. A stream timeline places a normal table-weight label on its bar or
beside its milestone. Short intervals keep their measured length. Open the source from the mark and put related
investigations on their own routes. When sources coincide, offer their distinct destinations in one chooser.

## Intrinsic geometry & zero card bloat

Let the 5 page archetypes own spacing, bleed, and borders. Never wrap tables, metrics, or charts in bordered cards
(`UnsafePanel`) or manual inset wrappers (`UnsafePageInset`):

- `CollectionPage` and `CollectionSection` span edge-to-edge (`bleed="full"`); their title header, search/filter
  controls, and cells own their own inner padding.
- `RecordPage.Body` applies its standard page inset intrinsically.
- `WorkspacePage` applies `bleed="inset"` by default for charts/forms and `bleed="full"` for edge-to-edge tables or
  calendars.
- Use `ReadingColumn` only for centered prose or bounded-measure forms.

Give each sentence a job. A label identifies a choice. A qualification identifies a material limit on the data. A
validation or access error explains what the user can do. Put optional methods and long identifiers in the detail view
or a named disclosure. Remove copy that narrates ordinary controls, repeats the heading, or describes internal matching
rules. Chart descriptions can identify a non-obvious sample, split, or source.

## No manual Refresh buttons

Never place a manual `Refresh`, `Reload`, or `Refetch` button in a page toolbar or header. Live reads update quietly in
the background while keeping authorized results in place (`ReadView` / `AsyncRegion` with `isRefreshing`, or
`CollectionPage` `read` retaining `rows`). Expose `Retry` **only** inside inline failure states (`ReadView`,
`EmptyState`, or a collection header failure popover when a background refresh fails). A reconnect or status change must
leave the row under the pointer in place.

## Scope controls and loading discipline

Never render unbounded entity lists (worlds, apps, tenants, projects) as `SegmentedControl` pills in a page header —
`SegmentedControl` is strictly for 2–4 fixed views. Put global scope pickers in `AppShell.sidebarControls` and
filterable entity selectors in `Combobox` or `CollectionPage` filters.

Never flash `"None"`, `0`, or `EmptyState` while async data is pending. Wrap async surfaces in `ReadView` (from
`/feedback`) or `AsyncRegion` with a placeholder matching the final rendered height (`ChartPlaceholder`,
`DataTablePlaceholder`, `Metric isLoading`, `RecordPage.Header isLoading`) so cold loads settle with zero layout shift.

## Automated checks

Enforce these defaults in CI and local checks:

- Static check: `pnpm exec mechane-elements-check src`
- Live browser DOM geometry check: `verifyMechanePage(page)` / `formatVerifyReport(report)` from
  `@mechane-ai/elements/verify`
