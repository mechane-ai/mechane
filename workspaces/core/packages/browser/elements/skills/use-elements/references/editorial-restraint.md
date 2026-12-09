# Editorial restraint & one task per page

## 1–2 blocks per view

Lead with the action the reader came to take. Cap every screen or active tab to **1–2 blocks**: one primary surface, or
one inset summary strip paired with one primary surface. When a destination needs more views, put them into unified
full-width sticky top tabs on `WorkspacePage` or `RecordPage.View` (`body={{ kind: 'tabs' | 'route-tabs', ... }}`,
`>= 2` tabs) or separate sidebar routes — never stack three or more vertical sections down one scrolling page or nest
page archetypes inside each other. Tabbed `RecordPage.View` allows zero `description`, `metrics`, or `hero` content
above the tab bar; put compact metadata in `meta` and overview blocks inside the first tab.

Separate dashboards (KPIs and charts in `WorkspacePage`) from full collection lists (`CollectionPage`) so each route has
one clear job. Full-page `RecordPage.View` drill-down is mandatory and `rowAction` is required on every table: link each
entity record to its detail route via `rowAction={{ href }}` so people can copy the address, open another tab, and
return to their place (opt out explicitly with `rowAction={{ mode: 'static', reason }}` only for static reference
tables). Keep `tableColumns.*` `secondary` subtext short and scannable — never multi-word prose sentences. Right-edge
slide-out inspector drawers and list pop-out panels are forbidden. Reserve `WorkbenchPage` / `Workbench` strictly for
tasks that genuinely require simultaneous context, such as inspecting a trace while scrubbing its timeline.

Give an overview one representation of its records. A stream timeline places a normal table-weight label on its bar or
beside its milestone. Short intervals keep their measured length. Open the source from the mark and put related
investigations on their own routes. When sources coincide, offer their distinct destinations in one chooser.

## Intrinsic geometry & zero card bloat

Let the 5 page archetypes own spacing, bleed, and borders. Never wrap tables, metrics, or charts in bordered cards
(`UnsafePanel`) or manual inset wrappers (`UnsafePageInset`):

- `CollectionPage` and `CollectionSection` span edge-to-edge (`bleed="full"`); their title header, search/filter
  controls, and cells own their own inner padding.
- `RecordPage.View` applies its standard page inset intrinsically.
- `WorkspacePage` applies `bleed="inset"` by default for charts/grids, `bleed="full"` for edge-to-edge tables or
  calendars, and `bleed="reading"` (or `ReadingColumn`) for centered prose or bounded-measure forms.
- Use `LinkCard` for flat destination link cards and `ActionCallout` for inline attention/decision strips instead of
  generic bordered `Panel` containers.

Give each sentence a job. A label identifies a choice. A qualification identifies a material limit on the data. A
validation or access error explains what the user can do. Put optional methods and long identifiers in the detail view
or a named disclosure. Remove copy that narrates ordinary controls, repeats the heading, or describes internal matching
rules. Chart descriptions can identify a non-obvious sample, split, or source.

## No manual Refresh buttons

Never place a manual `Refresh`, `Reload`, or `Refetch` button, icon-only refresh trigger, or toolbar action in a page
header. `PageAction` bans manual refresh labels at compile time (`NonRefreshLabel`) and runtime. Live reads update
quietly in the background while keeping authorized results in place (`ReadView`, `RecordPage.View` `read`, or
`CollectionPage` `read` retaining data). Show live/syncing/reconnecting/stale/offline status with `Freshness` (which
only offers `Retry` when `stale` or `offline`), and expose `Retry` **only** inside inline failure states (`ReadView`'s
initial error or stale-data failure banner, `EmptyState`, or a collection header failure popover). A reconnect or status
change must leave the row under the pointer in place.

## Scope controls and loading discipline

Never render unbounded entity lists (worlds, apps, tenants, projects) as `SegmentedControl` pills in a page header —
`SegmentedControl` is strictly for 2–4 fixed views (never dynamic `.map` lists). Put global scope pickers in
`AppShell.sidebarControls`, page scope pickers in `WorkspacePage` `scopeControl`, and filterable entity selectors in
`Combobox`, `SelectControl`, or `CollectionPage` filters.

Never flash `"None"`, `0`, or `EmptyState` while async data is pending, and never flash skeletons on back-navigation to
a previously visited route. Back reads with a persistent client cache (`@tanstack/db` or `@tanstack/query-core` /
`@tanstack/react-query`) and wrap async surfaces in `ReadView` (from `/feedback`) — or pass `read` directly to
`RecordPage.View` / `CollectionPage` / `CollectionSection` — with a placeholder matching the final rendered height
(`WorkspacePagePlaceholder`, `DataTablePlaceholder`, `DetailsPlaceholder`, `ConversationPlaceholder`,
`FieldPlaceholder`, `ChartPlaceholder`, `Metric isLoading`) so cold loads settle with zero layout shift.

## Automated checks

Enforce these defaults in CI and local checks:

- Static `oxc-parser` AST check (16 semantic rules, plus `--max-unsafe=<N>` migration ratchet):
  `pnpm exec mechane-elements-check src`
- Synchronous Vitest/JSDOM DOM check (including `table-secondary-too-long`, `tab-bar-not-top-level`,
  `flush-tab-to-full-bleed-gap`, and `cell-alignment-mismatch`): `verifyMechaneDocument(root?, options?)` from
  `@mechane-ai/elements/verify`
- Live browser DOM geometry check: `verifyMechanePage(page, options?)` / `formatVerifyReport(report)` from
  `@mechane-ai/elements/verify`
- Cached route revisit check: `verifyNavigationNoFlash(root?)` / `assertNoNavigationFlash(root?)` from
  `@mechane-ai/elements/verify`
