# One task per page

Lead with the action the reader came to take. Separate dashboards (KPIs and charts) from full collection lists so each
page has one clear job. A collection opens with its titled full-width list (`CollectionPage`). Full-page `RecordPage`
drill-down is mandatory: link each record to its detail route via `rowAction={{ href }}` so people can copy the address,
open another tab and return to their place. Right-edge slide-out inspector drawers and list pop-out panels are
forbidden. Give an independent investigation its own destination. Keep a chart and its breakdown together when both
answer the same question. A dedicated `Workbench` is appropriate only when the task genuinely requires simultaneous
context, such as inspecting a trace while scrubbing its timeline.

Give an overview one representation of its records. A stream timeline places a normal table-weight label on its bar or
beside its milestone. Short intervals keep their measured length. Open the source from the mark and put related
investigations on their own routes. When sources coincide, offer their distinct destinations in one chooser.

## Surfaces and copy

Use the collection directly in its working pane. Its heading and row dividers span both edges. The heading and cells own
their inner padding. Use a reading column for an article or form. Compare both outer edges and the first text position
independently before adding a wrapper.

Give each sentence a job. A label identifies a choice. A qualification identifies a material limit on the data. A
validation or access error explains what the user can do. Put optional methods and long identifiers in the detail view
or a named disclosure. Remove copy that narrates ordinary controls, repeats the heading or describes internal matching
rules. Chart descriptions can identify a non-obvious sample, split or source.

## Scope controls and loading discipline

Never render unbounded entity lists (worlds, apps, tenants, projects) as `SegmentedControl` pills in
`PageLayout.actions` — `SegmentedControl` is strictly for a small fixed set of views. Put global scope pickers in
`AppShell.sidebarControls` and filterable entity selectors in `Combobox` or `CollectionFilters`.

Never flash `"None"`, `0`, or `EmptyState` while async data is pending. Size every loading placeholder to match the
final rendered height (`ChartPlaceholder`, `DataTablePlaceholder`, `Metric isLoading`, `RecordPage.Header isLoading`) so
cold loads settle with zero layout shift.

## Background updates

Keep a usable authorized collection in place during a refresh. An explicit refresh reports progress on its trigger. When
stale data matters to the task, expose its status and recovery on an existing stable control. Preserve a visible
recovery path for a failed initial read. A reconnect or status change must leave the row under the pointer in place.
