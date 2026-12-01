# Editorial restraint & Lego-block defaults

Elements apps are calm, hairline-divided analytical workspaces—not card grids or prose-heavy dashboards.

## Dashboard composition

Group the views a reader needs for one decision. For a usage dashboard, headline metrics and time series help the reader
locate a spike. Keep the per-day breakdown directly below when the user needs to inspect that spike. Link to a record or
open an inspector for its details. The `workspace-report` catalog recipe shows this composition. Give an independent
investigation its own route.

## Section geometry

Place a full-width table directly inside `PageSection`. Keep an inset summary in `PageSection.summary`, and reading
content in `PageInset`. Headers, tables and plots supply their own visual structure. Use a `Panel` for a unit that needs
its own boundary, such as a separate decision.

## Zero-slop copy budget

- Omit chart `description` unless it communicates non-obvious data provenance (sample window, split, or filter). Never
  write UI instructions (`"Hover to inspect..."`, `"Click any cell..."`, `"Check rows to filter"`) or restate what the
  title, axes, and legend already show (`"Dashed curve marks..."`, `"Higher is better..."`).
- Keep table rows scannable: concise single-line primary labels, short badge tokens, and tabular numbers. Put long prose
  and raw metadata in the click-through inspector pane or drawer.
- Never show raw backend slugs (`w5_v3_d1536_t115...`) in primary labels; map them to short human labels and keep the
  raw identifier in the inspector with `CopyValue`.

## Shell & collection Lego blocks

- **Area-forking rail:** Put top-level areas in `AppShell.rail` and Settings/account controls in `AppShell.railFooter`.
  Swap `AppShell.sidebar` to show only the active area's pages—never duplicate every page on both the rail and sidebar.
- Keep successful background reads quiet. A pending explicit refresh belongs on the action the user pressed. Show
  stale-data or failure feedback beside affected records with a useful recovery action.
- Use `CollectionPage` for a finite, locally searchable collection. Use a controlled `DataTable` when a server owns
  paging, filtering or sorting. Searching only the loaded page gives incomplete results.
