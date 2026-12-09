# Release notes for applications

Newest first. Each section lists what an application must change, then what it may adopt.

## 0.100.0

Elements unifies top full-width sticky tabs across `WorkspacePage` and `RecordPage.View`, makes entity table rows
clickable by default (`rowAction` required), ships `ThemeProvider`, `JsonViewer allowRawToggle`, `DetailsPlaceholder`,
`ConversationPlaceholder`, `FieldPlaceholder` (in `/feedback`), a canonical Tenet `0.50.1` downstream contract template,
and expands `mechane-elements-check` (16 rules + `--max-unsafe=<N>`) and `@mechane-ai/elements/verify`
(`verifyNavigationNoFlash` / `assertNoNavigationFlash`, `table-secondary-too-long`, `tab-bar-not-top-level`,
`flush-tab-to-full-bleed-gap`, `cell-alignment-mismatch`).

### Breaking changes

- **`rowAction` is required on `CollectionPage`, `CollectionSection`, and `DataTable`.** Pass `rowAction={{ href }}`
  (preferred full-page `RecordPage.View` drill-down) or `rowAction={{ onAction }}` for entity tables, or opt out
  explicitly with `rowAction={{ mode: 'static', reason: '…' }}` for static reference tables.
- **Unified top full-width sticky tabs on `RecordPage.View` (zero content above tabs).** When `RecordPage.View` uses
  `body.kind: 'tabs'` or `'route-tabs'`, `description`, `metrics`, and `hero` are disallowed at the type level so the
  tab bar sits flush beneath the top breadcrumb toolbar (`backLabel / title`, `meta`, `status`, `freshness`, `actions`).
  Move overview metrics or media into the first tab. Each tab supports `bleed?: 'inset' | 'full' | 'reading'`.
- **Automatic `CollectionSection` tab-bar control hoisting.** A `CollectionSection` rendered inside a tabbed
  `WorkspacePage` or `RecordPage.View` automatically portals its Find, Filters, and actions into the parent tab bar and
  hides its redundant title row (set `showHeader` to opt out).

### Adopt

- **`ThemeProvider`, `useTheme`, and `applyDocumentTheme` from `@mechane-ai/elements/theme`.** Persists
  `'system' | 'light' | 'dark'` preference and keeps `document.documentElement` synchronized for portaled overlays.
- **`JsonViewer allowRawToggle` and `defaultView="tree" | "code"`** from `@mechane-ai/elements/content`.
- **Domain placeholders:** `DetailsPlaceholder` (`/collections`), `ConversationPlaceholder` (`/ai`), and
  `FieldPlaceholder` (`/feedback`).
- **Expanded static & DOM guardrails:**
  - `mechane-elements-check --max-unsafe=<N>` ratchets `/unsafe` imports downward during migration, and adds
    `mechane/no-prose-in-table-secondary`, `mechane/no-ephemeral-page-fetch`, `mechane/no-adhoc-layout-classname`, and
    `mechane/no-raw-html-controls`.
  - `@mechane-ai/elements/verify` adds `verifyNavigationNoFlash` / `assertNoNavigationFlash` for cached route revisit
    tests (`@tanstack/db` / `@tanstack/query-core`), plus `table-secondary-too-long`, `tab-bar-not-top-level`,
    `flush-tab-to-full-bleed-gap`, `cell-alignment-mismatch`, `too-many-toolbar-actions`, `nested-page-archetype`, and
    `panel-wrapping-data-surface`.
- **Canonical Tenet `0.50.1` contract template:** copy
  `node_modules/@mechane-ai/elements/templates/contract/CONTRACT.md` to `.contracts/mechane-elements/CONTRACT.md` in
  downstream apps.

## 0.90.0

Elements consolidates page composition around closed archetypes (`WorkspacePage`, `RecordPage.View`, `WorkbenchPage`,
`CollectionPage`, `CollectionSection`, `FocusPage`), introduces `Freshness`, `ConfirmDialog`, `LinkCard`, and
`ActionCallout`, expands `ChartGrid` and `tableColumns`, demotes 24 low-level/compound primitives to
`@mechane-ai/elements/unsafe`, and upgrades `mechane-elements-check` to an `oxc-parser` AST analyzer with 11 semantic
rules alongside synchronous `verifyMechaneDocument` for Vitest/JSDOM.

### Breaking changes

- **Demoted 24 low-level/compound exports to `@mechane-ai/elements/unsafe`.** Each JSX component in `/unsafe` requires a
  concrete `reason` prop (at least 10 characters, non-trivial).

  | Previous entry | Removed export                                                                                                                                   | Preferred replacement                                                                                                                             | Escape hatch (`@mechane-ai/elements/unsafe`)                                                                                                                                                          |
  | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `/layout`      | `RecordPage.Layout`, `Body`, `Content`, `Header`, `Aside`                                                                                        | `RecordPage.View` (`read`, `hero`, `aside`, `actions`, `status`, `freshness`, `tabs`, `route-tabs`)                                               | `UnsafeRecordPage`                                                                                                                                                                                    |
  | `/layout`      | `FigureGrid`                                                                                                                                     | `ChartGrid` from `/charts` (`layout="auto" \| "2-up" \| "hero-aside" \| "3-up"`, `title`)                                                         | `UnsafeFigureGrid` (`reason`)                                                                                                                                                                         |
  | `/layout`      | `Resizable`, `ViewStack`                                                                                                                         | `Workbench` / `WorkbenchPage`, `WorkspacePage` `tabs` / `route-tabs`                                                                              | `UnsafeResizable`, `UnsafeViewStack` (`reason`)                                                                                                                                                       |
  | `/navigation`  | `ContentTabs`                                                                                                                                    | `RecordPage.View` (`tabs` / `route-tabs`) or `WorkspacePage` (`tabs` / `route-tabs`)                                                              | `UnsafeContentTabs` (`reason`)                                                                                                                                                                        |
  | `/collections` | `Inspector`                                                                                                                                      | `WorkbenchPage` / `Workbench` (`inspector` slot) or full-page `RecordPage.View`                                                                   | `UnsafeInspector` (`reason`)                                                                                                                                                                          |
  | `/collections` | `CollectionFilterChips`, `DisplayOptions`, `CollectionPagination`, `CollectionScroll`, `CollectionEnd`, `ListFooter`, `DataTableTextPlaceholder` | `CollectionPage` / `CollectionSection` (`pagination`, `endContent`, `window`), `DataTablePlaceholder`                                             | `UnsafeCollectionFilterChips`, `UnsafeDisplayOptions`, `UnsafeCollectionPagination`, `UnsafeCollectionScroll`, `UnsafeCollectionEnd`, `UnsafeListFooter`, `UnsafeDataTableTextPlaceholder` (`reason`) |
  | `/collections` | `FilterChips` (colliding re-export)                                                                                                              | `FilterChips` from `@mechane-ai/elements` (root)                                                                                                  | —                                                                                                                                                                                                     |
  | `/feedback`    | `AsyncRegion`, `ContentReveal`, `Skeleton`, `SkeletonText`, `Spinner`, `ButtonPlaceholder`, `FieldPlaceholder`                                   | `ReadView` / `ReadState<T>`, `WorkspacePagePlaceholder`, `ChartPlaceholder`, `DataTablePlaceholder`, `Metric isLoading`, `RecordPage.View` `read` | `UnsafeAsyncRegion`, `UnsafeContentReveal`, `UnsafeSkeleton`, `UnsafeSkeletonText`, `UnsafeSpinner`, `UnsafeButtonPlaceholder`, `UnsafeFieldPlaceholder` (`reason`)                                   |
  | `.` (root)     | `Columns`, `Prose`, `IconLink`                                                                                                                   | `ChartGrid`, `MetricGrid`, `ReadingColumn`, `LinkCard`, `RouteLink`, `PageAction` (`navigate`)                                                    | `UnsafeColumns`, `UnsafeProse`, `UnsafeIconLink` (`reason`)                                                                                                                                           |
  | `.` (root)     | `PanelProps`, `SectionHeadingProps` (orphaned types)                                                                                             | `UnsafePanelProps`, `UnsafeSectionHeadingProps` from `/unsafe`                                                                                    | `UnsafePanelProps`, `UnsafeSectionHeadingProps`                                                                                                                                                       |
  | `/forms`       | `Select`                                                                                                                                         | `SelectControl` (finite strings) or `Combobox` (searchable / large sets)                                                                          | `UnsafeSelect`                                                                                                                                                                                        |

- **Typed `actions` on `CollectionPage` and `CollectionSection`.** Untyped `actions?: ReactNode` was removed. Pass a
  single `action?: PageAction` or a bounded 1–3 tuple `actions?: PageActions`, plus `status`, `freshness`, and
  `selectionActions`.
- **Compile-time `NonRefreshLabel` ban on `PageAction`.** Labels beginning with `Refresh`, `Reload`, or `Refetch` (up to
  2 words) are now rejected at compile time in addition to runtime assertions and `mechane-elements-check`. Use
  `Freshness` (`freshness` prop) for live status and stale/offline `Retry`.

### Migration snippets

```tsx
// Before: RecordPage compound parts + manual AsyncRegion
import { AsyncRegion } from '@mechane-ai/elements/feedback';
import { RecordPage } from '@mechane-ai/elements/layout';

<RecordPage.Layout backLabel="Runs" backHref="/runs">
  <RecordPage.Body>
    <RecordPage.Content>
      <RecordPage.Header title={run?.name} isLoading={isPending} />
      <AsyncRegion state={state} placeholder={placeholder} label="Loading run">
        {content}
      </AsyncRegion>
    </RecordPage.Content>
    <RecordPage.Aside label="Properties">{aside}</RecordPage.Aside>
  </RecordPage.Body>
</RecordPage.Layout>;

// After: RecordPage.View with built-in ReadState, aside, freshness, and bounded actions
import { RecordPage } from '@mechane-ai/elements/layout';

<RecordPage.View
  backLabel="Runs"
  backHref="/runs"
  read={runRead}
  placeholder={placeholder}
  render={(run) => ({
    title: run.name,
    freshness: runFreshness,
    actions: [
      { kind: 'copy', label: 'Copy ID', value: run.id },
      {
        kind: 'destructive',
        label: 'Delete run',
        confirmTitle: 'Delete run?',
        confirmDescription: `This permanently removes ${run.name}.`,
        requireTypedMatch: run.name,
        onConfirm: () => deleteRun(run.id),
      },
    ],
    aside: { label: 'Properties', content: aside },
    body: { kind: 'single', content: content(run) },
  })}
/>;
```

```tsx
// Before: FigureGrid + ToneScope + ChartLink
import { ChartLink, ToneScope } from '@mechane-ai/elements/charts';
import { FigureGrid } from '@mechane-ai/elements/layout';

<ToneScope ids={ids}>
  <ChartLink>
    <FigureGrid layout="2-up">{charts}</FigureGrid>
  </ChartLink>
</ToneScope>;

// After: ChartGrid owns layout presets, title, ToneScope, and ChartLink
import { ChartGrid } from '@mechane-ai/elements/charts';

<ChartGrid layout="2-up" title="Training dynamics" ids={ids}>
  {charts}
</ChartGrid>;
```

```tsx
// Before: untyped CollectionPage actions + manual ReadState adapter
<CollectionPage
  title="Runs"
  actions={<Button onClick={onCreate}>New run</Button>}
  read={toCollectionRead(runsRead)}
  {...tableProps}
/>;

// After: typed PageActions, Freshness, selectionActions, and direct ReadState
<CollectionPage
  title="Runs"
  read={runsRead}
  freshness={runsFreshness}
  actions={[{ kind: 'create', label: 'New run', onAction: onCreate }]}
  selectionActions={[{ kind: 'export', label: 'Export selected', onAction: onExportSelected }]}
  {...tableProps}
/>;
```

### Adopt

- **`WorkspacePage` upgrades** (`@mechane-ai/elements/layout`): bounded 1–3 typed `actions`
  (`create | navigate | export | copy | menu | action | destructive` with built-in `ConfirmDialog`), `status`,
  `freshness`, `breadcrumbs`, `scopeControl`, `bleed: 'inset' | 'full' | 'reading'`, `body.kind: 'route-tabs'` (for
  router `<Outlet />` layout routes), and `WorkspacePagePlaceholder` for zero-CLS cold shells.
- **`WorkbenchPage` and `WorkbenchScroll bleed="inset"`** (`@mechane-ai/elements/layout`): full-height workbench page
  shell with standard top toolbar chrome (`title`, `back`, `status`, `freshness`, typed `actions`).
- **`RecordPage.View` upgrades** (`@mechane-ai/elements/layout`): built-in `read: ReadState<Data>` + `placeholder` +
  `render`, `hero` media/replay slot, `aside`, `actions` (1–3), `status`, `freshness`, controlled `tabs` (`selectedId` /
  `onSelectTab`), and `route-tabs`.
- **`CollectionPage` and `CollectionSection` upgrades** (`@mechane-ai/elements/collections`): `CollectionPage back`,
  `CollectionSection layout="fill"` (viewport-fill inside tabbed shells), `selectionActions`, `status`, `freshness`, and
  direct `ReadState<ReadonlyArray<Row>>` support in `read`.
- **`Freshness` and `FreshnessState`** (`@mechane-ai/elements/feedback`): quiet live-data indicator
  (`live | syncing | reconnecting | stale(onRetry) | offline(onRetry)`) where `onRetry` is type-impossible while live or
  syncing.
- **`ReadView` stale-data failure banner, `mapReadState`, and `combineReadStates`** (`@mechane-ai/elements/feedback`):
  failed background refreshes surface an inline non-blocking failure banner with `Retry` above retained data instead of
  dropping the error silently.
- **`ConfirmDialog`** (`@mechane-ai/elements/overlays`): closed declarative confirmation modal with optional
  `requireTypedMatch`.
- **`LinkCard` and `ActionCallout`** (`@mechane-ai/elements`): flat destination card and inline attention/decision strip
  replacing generic bordered `Panel` containers.
- **`ChartGrid`** (`@mechane-ai/elements/charts`): `layout="auto" | "2-up" | "hero-aside" | "3-up"`, optional `title` /
  `description`, and built-in `ToneScope` + `ChartLink`.
- **`tableColumns` upgrades** (`@mechane-ai/elements/collections`): `timestamp` (`format: 'relative'`, `tooltip`),
  `status` (`variant: 'status' | 'badge'`) + `badge`, `number` (`format`, `secondary`), `identifier`, per-row
  `copyLabel` on `copyId`, `shouldTruncate`, and `unsafeCell` (`reason`).
- **Automatic `QueryFrameContext` reset** inside `Dialog.Popup` and `Popover.Popup` so tables and controls in overlays
  never collide with an enclosing collection frame.
- **`oxc-parser` AST `mechane-elements-check`** (11 semantic rules: `no-refresh-button` including `aria-label` / `title`
  / refresh icons, `max-blocks-per-view`, `no-detached-table-query`, `no-panel-card-bloat` full ancestor walk,
  `no-unsafe-import`, `no-unsafe-without-reason` >=10 chars + aliased imports, `no-inline-style` including variables,
  `no-segmented-control-overcrowded`, `no-dual-controlled-props`, `no-nested-page-archetypes`, and
  `no-ui-sdk-alongside-elements`).
- **`@mechane-ai/elements/verify` upgrades**: synchronous `verifyMechaneDocument(root?, options?)` for Vitest/JSDOM
  tests, new checks `table-in-inset-bleed`, `chart-in-full-bleed`, and `segmented-control-overcrowded`, plus fixed
  nested block counting and `RecordPage` bleed handling.

## 0.80.0

Elements locks page composition to five closed archetypes (`CollectionPage`, `RecordPage`, `WorkspacePage`, `Workbench`,
`FocusPage`), makes `DataTable` strictly static, moves legacy low-level layout and query primitives to
`@mechane-ai/elements/unsafe` (with a required `reason` prop), bans manual Refresh buttons, and ships executable static
and Playwright verification gates.

### Breaking changes

- **Closed 5 page archetypes & removed low-level primary exports.** Low-level layout, card, tab, drawer, and standalone
  collection-query exports were removed from primary entry points and moved to `@mechane-ai/elements/unsafe` with
  `Unsafe*` prefixes (and a mandatory non-empty `reason` prop on every JSX component).

  | Previous entry | Removed export          | Preferred replacement                                                                   | Escape hatch (`@mechane-ai/elements/unsafe`) |
  | -------------- | ----------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------- |
  | `/layout`      | `PageLayout`            | `WorkspacePage`, `CollectionPage`, `RecordPage`, `Workbench`, or `FocusPage`            | `UnsafePageLayout` (`reason`)                |
  | `/layout`      | `PageSection`           | `WorkspacePage` (`single`, `summary-and-surface`, or `tabs`) / `CollectionSection`      | `UnsafePageSection` (`reason`)               |
  | `/layout`      | `PageInset`             | Intrinsic insets (`WorkspacePage` `bleed="inset"`, `RecordPage.Body`, `ReadingColumn`)  | `UnsafePageInset` (`reason`)                 |
  | `/layout`      | `CollectionLayout`      | `CollectionPage` or `CollectionSection`                                                 | `UnsafeCollectionLayout` (`reason`)          |
  | `/layout`      | `ToolbarAction`         | Typed `action` (`PageAction`) on `WorkspacePage` / `RecordPage.View` / `CollectionPage` | `UnsafeToolbarAction` (`reason`)             |
  | `.` (root)     | `Panel`                 | Flat `MetricGrid`, `WorkspacePage`, `CollectionPage`, or `RecordPage`                   | `UnsafePanel` (`reason`)                     |
  | `.` (root)     | `SectionHeading`        | `CollectionSection`, `WorkspacePage`, or `Subheading`                                   | `UnsafeSectionHeading` (`reason`)            |
  | `/overlays`    | `Drawer`                | `AppShell` (owns phone nav drawer) or full-page `RecordPage`                            | `UnsafeDrawer`                               |
  | `/navigation`  | `Tabs`                  | `WorkspacePage` `body={{ kind: 'tabs', ... }}` or `ContentTabs`                         | `UnsafeTabs`                                 |
  | `/collections` | `CollectionToolbar`     | `CollectionPage` or `CollectionSection`                                                 | `UnsafeCollectionToolbar` (`reason`)         |
  | `/collections` | `TableQueryFrame`       | `CollectionPage` or `CollectionSection`                                                 | `UnsafeTableQueryFrame` (`reason`)           |
  | `/collections` | `CollectionFilters`     | `CollectionPage` / `CollectionSection` `query.filters`                                  | `UnsafeCollectionFilters`                    |
  | `/collections` | `useCollectionControls` | `CollectionPage` or `CollectionSection`                                                 | `useUnsafeCollectionControls`                |
  | `/collections` | `useLocalTableQuery`    | `CollectionPage` / `CollectionSection` `query={{ mode: 'local', ... }}`                 | `useUnsafeLocalTableQuery`                   |

- **`DataTable` is strictly static.** `DataTable` from `@mechane-ai/elements/collections` now accepts only
  `query={{ mode: 'static', reason }}`. Passing `mode: 'local'`, `'controlled'`, or `'frame'` is a type error — move
  searchable or filterable tables to `CollectionPage` or `CollectionSection` so search and filters attach directly to
  the title header. (Legacy queried tables remain available only as `UnsafeDataTable` from `/unsafe` with `reason`.)
- **`RecordPage.Body` owns its page inset.** Remove outer `PageInset` wrappers inside `RecordPage.Body` to avoid double
  padding. Keep `ReadingColumn` only when prose or forms need a bounded line measure.
- **No manual Refresh actions.** `PageAction` (`'create' | 'navigate' | 'export' | 'action'`) throws at runtime if
  `label` matches `Refresh`, `Reload`, or `Refetch`. Live reads update quietly; expose `Retry` only inside inline
  failure states (`ReadView`, `EmptyState`, or a collection header failure popover).

### Migration snippets

```tsx
// Before: stacked PageLayout + PageSection + PageInset
import { PageInset, PageLayout, PageSection } from '@mechane-ai/elements/layout';

<PageLayout title="Overview">
  <PageSection title="Summary" summary={<MetricGrid metrics={metrics} />}>
    <PageInset>
      <RunsChart {...chartProps} />
    </PageInset>
  </PageSection>
  <PageSection title="Breakdown">
    <DataTable rows={rows} columns={columns} query={{ mode: 'local', search: (r) => r.name }} />
  </PageSection>
</PageLayout>;

// After: WorkspacePage with tabs (>= 2) and CollectionSection (header-fused query)
import { CollectionSection, MetricGrid, tableColumns } from '@mechane-ai/elements/collections';
import { WorkspacePage } from '@mechane-ai/elements/layout';

<WorkspacePage
  title="Overview"
  body={{
    kind: 'tabs',
    label: 'Overview views',
    tabs: [
      {
        id: 'trends',
        label: 'Trends',
        content: {
          kind: 'summary-and-surface',
          summary: <MetricGrid metrics={metrics} />,
          surface: <RunsChart {...chartProps} />,
          bleed: 'inset',
        },
      },
      {
        id: 'breakdown',
        label: 'Breakdown',
        content: {
          kind: 'single',
          bleed: 'full',
          surface: (
            <CollectionSection
              title="Breakdown"
              columns={[tableColumns.primary({ id: 'name', label: 'Name', text: (r) => r.name })]}
              getRowId={(r) => r.id}
              read={{ state: 'ready', rows }}
              empty="No records."
              query={{ mode: 'local', search: (r) => r.name, filters: { reason: 'No facets.' } }}
            />
          ),
        },
      },
    ],
  }}
/>;
```

```tsx
// Before: RecordPage.Layout + manual PageInset
import { PageInset, RecordPage } from '@mechane-ai/elements/layout';
<RecordPage.Layout backLabel="Runs" backHref="/runs">
  <RecordPage.Body>
    <PageInset>
      <RecordPage.Header title={run.name} />
      {body}
    </PageInset>
  </RecordPage.Body>
</RecordPage.Layout>;

// After: flat RecordPage.View (or RecordPage.Body, which now applies inset automatically)
import { RecordPage } from '@mechane-ai/elements/layout';
<RecordPage.View
  backLabel="Runs"
  backHref="/runs"
  title={run.name}
  metrics={<MetricGrid metrics={metrics} />}
  body={{ kind: 'single', content: body }}
/>;
```

```tsx
// Temporary escape hatch during migration (requires a concrete reason)
import { UnsafePageLayout } from '@mechane-ai/elements/unsafe';
<UnsafePageLayout reason="Custom multi-pane canvas pending migration to Workbench" title="Canvas">
  {children}
</UnsafePageLayout>;
```

### Adopt

- **`WorkspacePage` and typed `PageAction`** from `@mechane-ai/elements/layout` — caps each view to `single`,
  `summary-and-surface`, or `tabs` (`>= 2`, route-backed via `href` or local).
- **`RecordPage.View`** from `@mechane-ai/elements/layout` — single-component flat record page with built-in inset,
  optional `metrics`, typed `action`, and `single` or `tabs` (`>= 2`) body.
- **`tableColumns`** from `@mechane-ai/elements/collections` — declarative `primary`, `text`, `status`, `copyId`,
  `number`, `timestamp`, and `link` column factories with built-in single-line truncation and alignment.
- **`ReadState<T>` and `ReadView`** from `@mechane-ai/elements/feedback` — canonical async read wrapper preserving
  loading placeholder geometry, showing inline `EmptyState` with `Retry` on failure, and retaining usable data quietly
  during background refreshes.
- **`pnpm exec mechane-elements-check [dir]`** — static guardrail CLI checking `no-refresh-button`,
  `max-blocks-per-view`, `no-detached-table-query`, `no-panel-card-bloat`, `no-unsafe-without-reason`,
  `no-inline-style`, and unapproved `/unsafe` imports (`--allow-unsafe` during incremental migrations).
- **`@mechane-ai/elements/verify`** — Playwright-compatible `verifyMechanePage(page, options)` and
  `formatVerifyReport(report)` checking `full-bleed-alignment`, `detached-query-controls`, `refresh-button-in-toolbar`,
  `too-many-blocks`, `table-cell-overflow`, and `horizontal-overflow`.

## 0.76.0

No change is required. `PipelineDiagram` and `PipelineDiagramPlaceholder` are added for left-to-right stage topology and
lineage views.

- **`PipelineDiagram` from `@mechane-ai/elements/charts/graph`.** Renders stages in automatic longest-path topological
  columns (with optional explicit `column` overrides and cycle-safe layout), auto-bounded `groups` boxes, smooth cubic
  Bézier edges with directional arrowheads and optional collision-checked midpoint labels, and upstream/downstream
  lineage highlighting on hover, focus, or selection. Linked stages render `RouteLink` cards calling `onNavigate(stage)`
  on unmodified primary clicks while preserving modifier-click new-tab navigation.
- **`PipelineDiagramPlaceholder` from `@mechane-ai/elements/charts/graph` and `@mechane-ai/elements/charts`.** Zero-CLS
  skeleton placeholder reserving the exact `FigureFrame` height (`compact`, `regular`, or `tall`) with neutral stage
  card columns while pipeline topology loads.

## 0.75.0

No change is required. JSON syntax highlighting is fixed, `RecordPage.Header` adds a compact scale, and `JsonViewer`
adds dense trace inspection controls.

- **Pierre JSON syntax highlighting (`CodeBlock` and `DiffViewer`).** Added `property`, `property.json_key`, `boolean`,
  and `constant` mappings to `highlightTheme` so JSON keys, strings, numbers, booleans, and `null` render with distinct
  `syntaxColors` tokens in light and dark themes.
- **`RecordPage.Header` `isCompact`.** Pass `isCompact` to render an operational record title at the compact section
  heading scale (and matching compact skeleton geometry while `isLoading` is true) instead of the 36px hero title.
- **`JsonViewer` trace/payload upgrades.** Added optional `defaultExpandedDepth` (default `1`), `maxHeight`
  (`number | 'none'`, default `400`), `variant` (`'default' | 'embedded'`), and `title` props, compact **Expand all** /
  **Collapse all** header controls for nested payloads, tighter monospace row density (`22px` minimum row height without
  bottom panel padding), and `syntaxColors` highlighting matching `CodeBlock`.

## 0.74.0

### Breaking changes

- **`Drawer` is locked to left-edge navigation only.** Removed `Drawer.Root` `side` and `Drawer.Popup` `size`.
  Right-edge slide-out drawers and pop-out inspectors are not a Mechane pattern — navigate collection row clicks to a
  full-page `RecordPage` with a shareable URL instead. `Drawer.Popup` keeps `overflow-x: hidden` and restores its fixed
  right-side hairline border for left-edge navigation sheets.
- **`CollectionPage` `inspector` removed.** `CollectionPage` is a pure full-width list; link each record to a full-page
  `RecordPage` via `rowAction={{ href }}`. For specialized simultaneous-context tools (such as trace scrubbing), compose
  `Workbench` directly.

### Adopt

- **`RecordPage` zero-CLS drill-down and metadata.** `RecordPage.Layout` widens `navigation` to accept
  `PageNavigationPlaceholder` (`{ isPlaceholder: true, items }`) and forwards `scrollRestorationId` to `PageLayout`.
  `RecordPage.Header` adds `meta` (for inline `Status`, `Badge`, `CopyValue` ID, and `Timestamp`), `isLoading`, and
  `hasDescription` so cold record loads hold exact heading and description geometry with zero CLS. Wrap
  `RecordPage.Body` in `ReadingColumn` (or `PageInset`) so text is not flush against the edge.
- **`ChartPlaceholder` from `@mechane-ai/elements/charts`.** Universal zero-CLS `AsyncRegion` placeholder wrapping
  `FigureLoading` with `height?: PlotHeight` (`compact` = 160px, `regular` = 260px, `tall` = 380px), `hasLegend`, and
  `title` (default `"Loading chart"`) so every chart family reserves its exact rendered height while pending.

## 0.73.0

No change is required. Two props are new, and two runtime behaviors are fixed.

- **`Drawer.Popup` `size`** accepts `"sm"` (400px), `"md"` (560px), or `"lg"` (760px), each capped at `100vw`, and clips
  horizontal overflow (`overflow-x: hidden`) so wide tables or code blocks inside right-edge drawers never clip controls
  or push the sheet offscreen. Omit `size` to preserve content-driven widths such as `AppShell`.
- **`CollectionPage` `inspector`** accepts a `Workbench` inspector (`{ label, content }`) and renders the table body
  inside a resizable split pane below the filter toolbar while preserving `window: { height: "fill" }`. Omit `inspector`
  for the existing full-width layout.
- **`EventStrip` sub-minute auto-domains and sub-second durations** now scale automatic domain padding proportionally to
  the event span instead of enforcing a 1-minute minimum pad, and format sub-second interval durations in milliseconds
  instead of `0 seconds`.
- **Chart and collection agent actions** (`Chart` `select` and `QueryControls` `setQuery`, `submitSearch`, `setFilter`)
  are now always exposed as methods that throw descriptive errors when unavailable instead of getters returning
  `undefined` or `null`, eliminating `[ui-sdk]` `agent.actions` dev/test warnings.

## 0.72.0

No change is required. Two props are new.

- **`Drawer.Root` `side`** opens a transient sheet from the `"left"` (default) or `"right"` edge and places the inner
  hairline border on the matching edge of `Drawer.Popup`. Use `RecordPage` for detail views that need a shareable URL
  and `Workbench` for persistent split views; use `Drawer` with `side="right"` for transient edge sheets and inspectors.
- **`AsyncRegion` `isRefreshing`** on `state="ready"` sets `aria-busy` on the rendered content wrapper while a
  background refresh runs, keeping children mounted without replaying reveal animations.

## 0.71.1

Returning to a source in a group focuses it in the timeline's source picker when later history moves it to another row.

## 0.71.0

`StreamTimeline` labels each interval or report on its time lane. To link both ends of an interval, supply its
`startSource` and keep the result in `href`. Give a long source title a shorter `displayLabel` when the lane needs one.
Pass `focusTime` to bring a search result into view and restore the position from `onNavigate` when the reader returns
from a source.

## 0.70.0

Applications can import `StreamTimeline` from `@mechane-ai/elements/charts/timeline` to browse linked streams on one
scrolling time axis. The `research-history` recipe takes stream rows with source links and an explicit time domain.

## 0.69.2

The `research-history` recipe shows one kind of event with a direct route to each source. Existing component APIs
require no changes.

## 0.69.1

An `EventStrip` time window clips marks. Its readout and accessible table retain the recorded endpoints and duration.

## 0.67.0

- Import `CollectionPage` and `CollectionSection` from `@mechane-ai/elements/collections`. Give the collection its read
  state and choose a local query for complete authorized rows or a controlled query for paged records. Its title owns
  the search and filter controls even when the page has navigation.
- Move record detail to a link. For simultaneous inspection, compose a dedicated `Workbench`. Move scope selection into
  the application's route and actions. Replace a collection notice with the specific failure or mutation feedback the
  user needs.

## 0.66.0

No change is required. Two parts are new.

- **`CardColumns` from `/collections`** shows records as cards in named columns, such as tasks by state. It takes
  `columns`, `getCardId`, `getCard` and a `locale`. Pass `onMoveCard` for a move menu on each card, and a card's
  `moveTargets` to limit its destinations. It has no drag and drop. `status` marks a pending or failed read.
- **`MessageReactions` from `/ai`** and a new `Message` `reactions` slot. The row shows reaction chips with counts and
  an add control over the emoji your app supplies as `choices`. It reports every change through `onReactionToggle`.
  Existing `Message` uses are unchanged.

## 0.65.0

- Remove `showNavigation` from page toolbars. In a workspace, the shell supplies navigation alongside a leading back
  action. Standalone pages and the shell's focus mode automatically omit the toggle.
- Provide a table, calendar grid or other full-width surface as `PageSection` children. Move a former `breakdown` value
  into children. Use `summary` for inset metrics. Wrap a form or reading block that relied on the old child inset in
  `PageInset`. Replace an existing `PageContent` wrapper with `PageInset` only where a local inset is intended.
- Remove wide or full-bleed `DetailPage` wrappers. Put sections directly in the layout. Replace centered `DetailPage`
  uses with `ReadingColumn` when the content needs a bounded line length.
- Remove `isFlush` from `WorkbenchScroll`. Its children and `RecordPage.Body` now span their pane. Wrap only the leaf
  form or explanation in `PageInset` when it needs space.
- Supply an inspector to `Workbench` when it is needed. Its desktop split is resizable by default. Remove `isResizable`
  and `inspectorInitialPercent`. Use `PageInset` for inset text inside the inspector.
- Move workspace selectors into `AppShell.sidebarControls`. The shell aligns controls with the navigation rows and
  handles the collapsed sidebar and the phone drawer.

## 0.49.1

Fixes from the first essay ported onto the teaching layers. No import changes. An essay written for 0.48 type checks
unchanged; it prints less and behaves differently in the places below.

### Behavior to check

- **A chart or scene inside an article `Figure` no longer prints its title or description.** The `Figure` caption names
  the figure, and the chart's `title` stays its accessible name. Remove any caption you shortened to avoid the
  repetition, and move words a reader needs from a chart `description` into the caption or the prose.
- **A turned-away face is not rendered.** A `SceneNode` or `SceneCard` draws only the face toward the reader, so a
  face-down card has no rank or suit in its text or its accessible name. A face with rich content remounts after a turn.
  A card's `id` still reaches the page: keep it free of the rank and suit when the card may be face down.
- **`ScenePoint` with `sets` or `onMove` is a slider.** It is its own Tab stop with `role="slider"`, moves on the step
  grid with the arrow keys, takes ten steps with Shift or Page Up and Page Down, and goes to the ends with Home and End.
  It no longer moves while it is the plot's arrow-key cursor.
- **Scenes are narrower before they scroll.** A wire now asks for the room its stroke, text and arrow need, not a fixed
  64 px. Remove a `minWidth` you set to stop a small diagram scrolling on a phone.
- **`SceneSlot` `isActive` only marks the slot.** Other objects no longer recede.
- **A pointer press that acts leaves nothing dimmed.** In a `Scene` with `onSelectedChange`, pressing an object with a
  pointer no longer fades the others. The arrow-key cursor keeps its emphasis.
- **`SceneCells` column labels wrap** above their column and a long word overhangs instead of being cut.
- **The essay's text column keeps its measure** at wide widths. A beat's paragraphs were up to 93 characters wide and
  are 68 again.
- **`Transport` and `ParamSlider` grow** to fill a flex row. A `ParamSlider` wraps below 12rem of room.
- **No scene text is under 12 px.** Small card corners and token captions were 11 px.

### Adopt

- **`Article` `hasContents={false}`** leaves the contents list out at every width, for a host with its own navigation.
  Control the beat through `lessonProps`.
- **Framed figures.** The article `Figure` takes `header` and `footer` strips for a figure's own controls and draws one
  hairline frame around the strips and the visual. `isFramed` frames a figure that has no controls. The strips are inert
  in the static view and the sheet.
- **`resetBeat`.** `useLesson(lesson).resetBeat(beat)` returns one beat's params to their opening values in one change.
  A beat owns the params its states name, or the ones listed in its new `params` field. `reset()` and `show()` still act
  on the whole lesson.
- **Timed and eased playback.** `Playback` `pace` also takes `{ run: 'short' | 'regular' | 'long', isEased? }`: the
  whole range plays in 2, 5 or 10 seconds on the shared clock, with an ease-out when asked.
- **Pressable scene parts.** `Scene` `onSelectedChange` with `selected={null}` makes a press an action, such as turning
  a card over. The new `labels.press` says what a press does in the plot's accessible name.
- **`SceneWire` `bend`** bows a wire off its line by a signed number of pixels, to pass a node that sits between its
  ends.
- **`SceneCells` cell `tone` and `isMuted`** color one cell with a chart tone or gray it out.
- **`CaptionScope` and `useIsCaptioned`** from `/charts` are what the article `Figure` uses. A custom captioned
  container wraps its charts in `CaptionScope` to get the same rule.

## 0.49

A research kit with the form, text and layout parts it needed. Nothing to change.

### Adopt

- **A research kit.** `/kits/research` has `FindingCard`, `MilestonePath`, `SpecimenDiff` and `WorkHeartbeat`, for
  tracking research milestones, paired specimen diffs, work reports and findings.
- **`TokenInput`** from `/forms`, with `fromText`, `toText`, `toLabel` and `defaultCodec`.
- **`TextMatch`** from `/content`, with `matchRanges`, `matchSegments` and `fuzzyScore`.
- **`FigureGrid` and `SidebarBrand`** from `/layout`.
- **Types:** `PanelProps` from the root entry, `MetricChange` from `/collections`, `ScatterDiagonal` from
  `/charts/cartesian` and `LensLayerGroup` from `/kits/interpretability`.

## 0.48

Elements has a teaching family: lessons, diagrams with identity, explorable essays and tutor tools. It adds six entries
and removes one. The only breaking change is that the `/kits/explainers` entry is gone. Its exports moved to the new
entries or were removed, with no aliases: change each import.

### Change

- **`/kits/explainers` is removed.** Each export has a new home or is gone, as the table shows. An essay is not a kit
  any more. It is an `Article` on a lesson, from `/article`, `/lesson` and `/scene`.

  | Old import from `/kits/explainers`                            | New import                               | What changed                                                                                                                                                                                                      |
  | ------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `BoundValue`                                                  | `BoundValue` from `/lesson`              | Nothing. Same props and types (`BoundValueProps`, `BoundValueScale`, `BoundValueChangeDetails`). Inside a lesson, `<Param name="…" />` is the bound value of a declared param.                                    |
  | `Explainer`                                                   | `Article` from `/article`                | The `figures` list is gone: figures are numbered in reading order from each `Figure`. `Article` needs `lesson` (from `defineLesson`), `locale` and `title`, and renders the lesson, tone scope and chart link.    |
  | `NumberedFigure`                                              | `Figure` from `/article`                 | `id`, `caption` and `children` are the same. It adds `description`, `reads` and `size`. It must sit inside an `Article`; outside one it shows an error.                                                           |
  | `FigureReference`                                             | `FigureReference` from `/article`        | Same `to` prop. The number comes from the article's `Figure`s.                                                                                                                                                    |
  | `Term`                                                        | `Term` from `/article`                   | Same `inspects` and `children`. It adds an optional `labels` prop with the hint text.                                                                                                                             |
  | `DiagramPart`                                                 | `DiagramPart` from `/article`            | Same `inspects`, `label` and `children`. It adds an optional `labels` prop.                                                                                                                                       |
  | `StorySteps`                                                  | `Scrolly` and `ScrollyStep`, or `Reveal` | Removed with its types `StoryStep`, `StoryStepChangeDetails`, `StoryStepsLabels` and `StoryStepsProps`. `ScrollyStep` sets lesson values (`values` or `state`) as the reader scrolls. It has no `inspected` prop. |
  | types `ExplainerProps`, `NumberedFigureProps`                 | `ArticleProps`, `FigureProps`            | Renamed with their components.                                                                                                                                                                                    |
  | types `TermProps`, `DiagramPartProps`, `FigureReferenceProps` | the same names from `/article`           | Moved. `TermProps` and `DiagramPartProps` add `labels`.                                                                                                                                                           |

  An essay that kept its numbers in React state moves them into `defineLesson`, and its prose reads them through `Param`
  and `Value`.

  ```tsx
  // Before
  import { Explainer, NumberedFigure, Term } from '@mechane-ai/elements/kits/explainers';
  <Explainer figures={['loss']}>
    <NumberedFigure id="loss" caption="Loss by step.">
      <CurveChart {...props} />
    </NumberedFigure>
  </Explainer>;
  // After
  import { Article, Beat, Figure } from '@mechane-ai/elements/article';
  <Article lesson={lesson} locale="en-US" title="Loss by step">
    <Beat id="training">
      <Figure id="loss" caption="Loss by step." description="A falling line.">
        <CurveChart {...props} />
      </Figure>
    </Beat>
  </Article>;
  ```

- **Chart marks carry their record id.** Marks a figure draws now write `data-chart-mark`, and `DotMark`, `BarMark` and
  `SymbolMark` from `/charts/plot` take a `mark` prop. A stylesheet or a script that matched marks by their other
  attributes can match this one. The attribute is added to `BarChart`, `ScatterPlot`, `DotPlot` and `StripPlot` marks
  and to every chart item the `Chart` primitive renders.

### Adopt

- **Six entries.** `/lesson` (`defineLesson`, `Lesson`, `Param`, `Value`, `Playback`, `Transport`, tweens), `/scene`
  (`Scene`, nodes, wires, plane marks, cards, cells, tokens, `SceneFlow`, `MorphScope`), `/article` (`Article`, `Beat`,
  `Figure`, `Scrolly`, `Predict`, `Challenge`, notes, `TeX`), `/mdx` (`Essay`, `essayComponents`), `/lesson/spec`
  (`validateLessonPlan`, `checkLesson`, `explainerGuide`) and `/lesson/agent` (`tutorTools`, `createLearnerTrace`,
  `playTour`).
- **`heatmapColor`** is exported from `/charts/matrix`, so a scene or an application colors a value on a matrix chart's
  scale.
- **Start an essay.** `pnpm exec mechane-elements-catalog --new-essay <directory>` copies an MDX essay starter into a
  new or empty directory.
- **A full example.** `recipes/counting-cards.tsx` (story `Recipes/Counting Cards`) is one essay that uses every layer.
- **Three skills.** `plan-lesson`, `write-explainer` and `review-explainer` ship in the package, and `--install-skills`
  installs them with the others.

## 0.47

Elements has a data display system. Every chart is built from one plot kernel and takes the same figure props. This
release breaks the API of every existing chart. There are no aliases: change each call site.

Elements no longer depends on `@visx/hierarchy`, `@visx/scale` or `@visx/shape`, and no chart uses them. If your app
imports `@visx/*` itself, add it to your own `package.json`: it no longer arrives through Elements. No export moved from
one entry to another in this release. The names that left an entry are listed under "Removed exports".

### Change

- **`locale` is required on every chart.** A number or a date is written from a declared format and the figure's
  `locale`, so a server and a browser render alike. Pass a BCP 47 tag such as `"en-US"`.
- **Formatter functions are gone.** `formatValue`, `formatX`, `formatY`, `formatTick`, `formatTimestamp`,
  `formatChange`, `formatCount`, `formatProbability` and `formatOffset` are replaced by declared formats: `Intl` options
  as a `ValueFormat` or a `TimeFormat` (which names its `timeZone`). A function is still accepted where no option can
  write the text. Ticks use the compact form of the format unless you set `tickFormat`.

  ```tsx
  // Before
  <BarChart formatValue={(value) => `${value.toFixed(1)} ms`} formatTick={(value) => `${value}`} />
  // After
  <BarChart locale="en-US" valueFormat={{ style: 'unit', unit: 'millisecond', maximumFractionDigits: 1 }} />
  ```

- **Selection is `selected` and `onSelectedChange`.** The `selection={{ selectedId, onSelect }}` object is removed, and
  so is the `ChartSelection` type.

  ```tsx
  // Before
  <Histogram selection={{ selectedId, onSelect: (id) => setSelectedId(id) }} />
  // After
  <Histogram selected={selectedId} onSelectedChange={(id) => setSelectedId(id)} />
  ```

- **Heights are named.** `height` takes `'compact'` (160 px), `'regular'` (260 px) or `'tall'` (380 px), not a number.
  `RelationGraph` `width` and `height` stay numbers: they are the extent of your node positions.
- **Limits are objects.** Every `MAX_*` export is removed, as the table under "Removed exports" shows.
- **`description` is a string** on every chart. It was a `ReactNode` on the time-series charts, `BarChart` and
  `FlowDiagram`.
- **Records take an optional `tone`.** An absent tone comes from the enclosing `ToneScope`, then from the record's
  place.
- **Removed exports.** Each name below left the entry shown and has the replacement beside it.

  | Entry               | Removed                                                                                     | Use instead                                                              |
  | ------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
  | `/charts`           | type `ChartSelection`                                                                       | `selected` and `onSelectedChange` props, and type `FigureSelectionProps` |
  | `/charts/cartesian` | types `ScatterRangeSelection` and `TimeRangeSelection`                                      | `range`, `onRangeChange` and `rangeStep` props                           |
  | `/charts/cartesian` | `MAX_SCATTER_POINTS`                                                                        | `scatterLimits.points`                                                   |
  | `/charts/matrix`    | `MAX_MATRIX_CELLS`                                                                          | `matrixLimits.cells`                                                     |
  | `/charts/matrix`    | `MAX_HEATMAP_TOKENS`                                                                        | `tokenHeatmapLimits.tokens`                                              |
  | `/charts/graph`     | `MAX_FLOW_NODES` and `MAX_FLOW_LINKS`                                                       | `flowLimits.nodes` and `flowLimits.links`                                |
  | `/charts/graph`     | `MAX_RELATION_NODES`, `MAX_RELATION_EDGES`, `MAX_RELATION_GROUPS`, `MAX_RELATION_DIMENSION` | `relationGraphLimits.nodes`, `.edges`, `.groups` and `.dimension`        |

  `ChartInputError` and `colorTone` were helpers inside the package and were never exported from an entry, so an app
  could not import them. They are gone. A chart now shows an invalid input with `FigureInvalid`, which `/charts/plot`
  exports for a chart you build yourself, and takes a hue from `ToneScope` or a record's `tone`.

#### Migration by chart

| Chart                                               | Before                                                                                              | After                                                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `LineChart`, `AreaChart`                            | `formatTimestamp`, `formatValue`, `formatTick`, `rangeSelection={{ value, onChange, step }}`        | `timeFormat`, `valueFormat`, `tickFormat`, `range`, `onRangeChange`, `rangeStep`, and `locale`                                  |
| `SmallMultiples`                                    | `formatTimestamp` on the group, `formatValue` and `formatTick` per panel                            | `timeFormat` and `locale` on the group, `valueFormat` and `tickFormat` per panel. Panels take no `locale`.                      |
| `Sparkline`                                         | No change                                                                                           | No change                                                                                                                       |
| `BarChart`                                          | `domain` required, `formatValue`, `formatTick`, `highlightedSeriesId`, `selection`, `height` number | `domain` optional (fitted from zero), `valueFormat`, `tickFormat`, `highlighted`, `selected`, `onSelectedChange`, `height` name |
| `BreakdownBar`, `Treemap`                           | `formatValue`, `selection`                                                                          | `valueFormat`, `selected`, `onSelectedChange`. `Treemap` `height` is a name.                                                    |
| `BridgeChart`                                       | `formatValue`, `formatChange`, `formatTick`, `selection`                                            | `valueFormat`, `changeFormat`, `tickFormat`, `selected`, `onSelectedChange`                                                     |
| `ScatterPlot`                                       | `xDomain`, `xLabel`, `formatX`, `yDomain`, `yLabel`, `formatY`, `rangeSelection`                    | `x` and `y` as `PlotAxis`, `range`, `onRangeChange`, `rangeStep={{ x, y }}`. A point `tone` is optional.                        |
| `Histogram`                                         | `domain`, `valueLabel`, `formatValue`, `maximumCount`, `countLabel`, `formatCount`                  | `value` and `count` as `PlotAxis`. The count domain starts at zero and is fitted when absent.                                   |
| `ECDF`                                              | `domain`, `valueLabel`, `formatValue`, `probabilityLabel`, `formatProbability`                      | `value` and `probability` as `PlotAxis`. The probability domain is `[0, 1]` when absent.                                        |
| `IntervalPlot`, `RankedBars`                        | `domain`, `valueLabel`, `formatValue`                                                               | `value` as `PlotAxis`. `intervalLabel` stays on `IntervalPlot`.                                                                 |
| `Matrix`, `TokenHeatmap`                            | `formatValue`, `selection`, required `description` and `emptyLabel`                                 | `valueFormat`, `selected`, `onSelectedChange`. `description` and `emptyLabel` are optional.                                     |
| `ColorLegend`                                       | `formatValue`                                                                                       | `valueFormat` and `locale`                                                                                                      |
| `RelationGraph`                                     | `selection`, required `description` and `emptyLabel`, node `tone` required                          | `selected`, `onSelectedChange`. `description` and `emptyLabel` optional, node `tone` optional.                                  |
| `FlowDiagram`                                       | `formatValue`, `selection`, `height` number                                                         | `valueFormat`, `selected`, `onSelectedChange`, `height` name                                                                    |
| `Waterfall`                                         | `label`, `selectedId`, `onSelect`, `formatOffset`, `emptyLabel` required                            | `title`, `selected`, `onSelectedChange`, `offsetFormat`, `locale`. `emptyLabel` is optional. Item `tone` is optional.           |
| `TimeSeriesChartPlaceholder`, `BarChartPlaceholder` | Frame props without `locale`                                                                        | Same frame props and `locale`. `BarChartPlaceholder` `height` is a name.                                                        |
| `SmallMultiplesPlaceholder`                         | `charts`, `height` number                                                                           | `charts`, `locale`, `height` name                                                                                               |

The most common calls, before and after:

```tsx
// BarChart
<BarChart domain={[0, 100]} formatValue={format} highlightedSeriesId={hovered} selection={{ selectedId, onSelect }} height={200} />
<BarChart locale="en-US" domain={[0, 100]} valueFormat={{ maximumFractionDigits: 1 }} highlighted={hovered} selected={selectedId} onSelectedChange={onSelect} height="regular" />

// LineChart (SmallMultiples panels take valueFormat and tickFormat, the group takes timeFormat)
<LineChart formatTimestamp={formatTime} formatValue={format} rangeSelection={{ value: range, onChange: setRange, step: 60_000 }} />
<LineChart locale="en-US" timeFormat={{ timeZone: 'UTC', timeStyle: 'short' }} valueFormat={{ maximumFractionDigits: 1 }} range={range} onRangeChange={setRange} rangeStep={60_000} />

// ScatterPlot
<ScatterPlot xDomain={[0, 1]} xLabel="Cost" formatX={usd} yDomain={[0, 1]} yLabel="Quality" formatY={percent} rangeSelection={{ value: range, onChange: setRange, xStep: 0.01, yStep: 0.01, locale: 'en-US' }} />
<ScatterPlot locale="en-US" x={{ label: 'Cost (USD)', domain: [0, 1], format: { style: 'currency', currency: 'USD' } }} y={{ label: 'Quality', domain: [0, 1], format: { style: 'percent' } }} range={range} onRangeChange={setRange} rangeStep={{ x: 0.01, y: 0.01 }} />

// Histogram
<Histogram domain={[0, 500]} valueLabel="Latency (ms)" formatValue={ms} maximumCount={400} countLabel="Requests" formatCount={count} />
<Histogram locale="en-US" value={{ label: 'Latency (ms)', domain: [0, 500], format: { maximumFractionDigits: 0 } }} count={{ label: 'Requests', domain: [0, 400], format: { maximumFractionDigits: 0 } }} />

// ECDF
<ECDF domain={[0, 500]} valueLabel="Latency (ms)" formatValue={ms} probabilityLabel="Share" formatProbability={percent} />
<ECDF locale="en-US" value={{ label: 'Latency (ms)', domain: [0, 500], format: { maximumFractionDigits: 0 } }} probability={{ label: 'Share of requests', format: { style: 'percent' } }} />

// IntervalPlot and RankedBars
<RankedBars domain={[0, 1]} valueLabel="Share of errors" formatValue={percent} />
<RankedBars locale="en-US" value={{ label: 'Share of errors', domain: [0, 1], format: { style: 'percent' } }} />

// Matrix and TokenHeatmap
<Matrix valueLabel="Weight" formatValue={weight} selection={{ selectedId, onSelect }} />
<Matrix locale="en-US" valueLabel="Weight" valueFormat={{ maximumFractionDigits: 2 }} selected={selectedId} onSelectedChange={onSelect} />

// Treemap, BreakdownBar and FlowDiagram
<Treemap formatValue={bytes} selection={{ selectedId, onSelect }} height={180} />
<Treemap locale="en-US" valueFormat={{ notation: 'compact' }} selected={selectedId} onSelectedChange={onSelect} height="compact" />

// BridgeChart
<BridgeChart formatValue={usd} formatChange={signedUsd} formatTick={compactUsd} />
<BridgeChart locale="en-US" valueFormat={{ style: 'currency', currency: 'USD' }} changeFormat={{ style: 'currency', currency: 'USD', signDisplay: 'exceptZero' }} />

// Waterfall
<Waterfall label="Request" selectedId={id} onSelect={setId} formatOffset={ms} />
<Waterfall title="Request" locale="en-US" selected={id} onSelectedChange={setId} offsetFormat={{ style: 'unit', unit: 'millisecond' }} />

// RelationGraph (width and height stay numbers)
<RelationGraph title="Dependencies" selection={{ selectedId, onSelect }} width={640} height={360} />
<RelationGraph locale="en-US" title="Dependencies" selected={selectedId} onSelectedChange={onSelect} width={640} height={360} />

// Sparkline: no change
<Sparkline title="Latency" summary="Steady" unit="ms" timestampUnit="seconds" series={series} valueDomain={[0, 300]} />
```

- **`BridgeChart` `changeFormat`** defaults to `valueFormat` with `signDisplay: 'exceptZero'` when `valueFormat` is
  options. When it is a function, the plus and minus prefix logic is unchanged.
- **A `timeFormat` function receives milliseconds**, whichever `timestampUnit` you declare. `timestampUnit` still tells
  the chart whether your timestamps are seconds or milliseconds.

### Behavior to check

- **Default heights changed.** Time-series charts, `BarChart` and `Treemap` default to `compact` (160 px), where they
  were 180, 200 and 180 px. `BridgeChart` defaults to `regular` (260 px), where it was 240 px. Pass `height="regular"`
  to keep a taller plot.
- **States are shared.** Loading shows `FigureLoading` at the chart's height. The time-series charts, `SmallMultiples`
  and `BarChart` keep their placeholders. Empty and invalid input use `FigureEmpty` and `FigureInvalid`.
- **A partial figure says so.** A chart given `coverage` states how much it draws beside its title, and the footnote
  names `source` and `transforms`.
- **Invalid input is refused with a reason.** Axis domains that exclude data, a log axis with zero, and unordered
  records show an invalid figure. Nothing is clamped or reordered.
- **Tick text and legends changed.** Tick text gains precision until neighbours differ, an axis longer than 120 px shows
  at least three ticks, and an axis that draws its title leaves a `style: 'unit'` out of its ticks. A legend that names
  things sits above the plot, and a color or size scale below it.
- **`IntervalPlot` and `RankedBars` write no value beside each row.** The readout and the exact-value table carry the
  exact values. Both take `height` for the room per row.
- **A hollow mark means missing.** A bin, cell or mark with no value is drawn hollow and read as "Unavailable".
- **Hues come from a scope.** A record with no `tone` takes its hue from the enclosing `ToneScope`, then from its place
  in the figure. Pin `tone` where color carries identity.

### Adopt

- **More charts.** 50 charts are registered in all. `/charts/trend` (`CurveChart`, `RunsChart`, `SlopeChart`,
  `BumpChart`, `HorizonChart`), `/charts/comparison` (`DotPlot`, `DumbbellPlot`, `BulletBar`), `/charts/relationship`
  (`ContourPlot`, `ScatterMatrix`, `ParallelCoordinates`, `EmbeddingMap`, `DensityMap`), `/charts/text`, `/charts/image`
  and `/charts/cells`. `BoxPlot`, `ViolinPlot`, `StripPlot` and `Ridgeline` join `/charts/distribution`.
  `ConfusionMatrix`, `CorrelationMatrix`, `AttentionMatrix` and `CalendarHeatmap` join `/charts/matrix`.
  `AttributionGraph` and `TreeDiagram` join `/charts/graph`. `Icicle` joins `/charts/hierarchy` and `EventStrip` joins
  `/charts/timeline`.
- **Newer props.** `valueLabel` titles the value axis of `LineChart`, `AreaChart`, `SmallMultiples` panels, `BarChart`
  and `BridgeChart`. `Sparkline` takes `layout`, matrices take `cellValues`, and `Waterfall` takes `description`,
  `actions`, `source` and `transforms`.
- **Linked figures.** `ToneScope` gives each id one hue in every figure. `ChartLink` and `ChartGrid` share one
  inspection between figures, so hovering a row in one figure marks the same id in the others. `CurveChart` and
  `DotPlot` take `highlighted` and follow the link when it is left out. `useScopedTone` and `useChartLinkControl` let
  prose and diagrams join in. `CurveChart` takes `labels` of `'legend'`, `'inline'` or `'none'`.
- **Statistics as functions.** `/charts/transforms` has bins, densities, fits, quantiles, ranks, smoothing and sampling,
  each with a `describe...` note for the footnote. `bin2d` counts points for `DensityMap`, and its rows count up from
  the lowest `y`.
- **Figure specs.** `/charts/figure` has `FigureSpec`, `validateFigureSpec`, `Figure`, `describeFigure`, `figureCharts`
  and `chartGuide`, so an agent or a server can describe a figure as JSON, check it, draw it and read it back as text.
  `chartGuide` has one entry per registered chart with what it shows and when to use it.
- **The plot kernel.** `/charts/plot` exports the scales, ticks, axes, marks and states that every chart uses, so you
  can build a chart the library lacks.
- **Kits.** `/kits/explainers`, `/kits/training`, `/kits/operations`, `/kits/evaluation` and `/kits/interpretability`
  compose charts into pages.
- **Large point maps.** `EmbeddingMap` draws up to 100,000 points on canvas and 1,000,000 with WebGL.

## 0.46

Every interactive component now runs on a UI SDK primitive. `@base-ui/react`, `@tanstack/react-virtual` and
`@shadcn/react` are no longer dependencies of the package.

### Change

- **`FilePicker` has a new API.** It was a native file input with `onChange`. It now takes
  `onValueChange(files, details)` with `accept`, `multiple`, `maxFiles`, `maxSize` and `minSize`. It lists the chosen
  files and shows why a file was refused.

  ```tsx
  // Before
  <FilePicker onChange={(event) => setFile(event.currentTarget.files?.[0])} />
  // After
  <FilePicker maxSize={32 * 1024 * 1024} onValueChange={(files) => setFile(files[0])} />
  ```

- **`ChartDatumButton` is removed.** Row charts handle their own rows. Pass `selection` to the chart instead.
- **`Accordion.Root` requires `aria-label` or `aria-labelledby`.**
- **`CSPProvider` takes `nonce` and `children` only.**
- **`Waterfall`'s `selectedRef` is `Ref<HTMLDivElement>`** and points at the selected row.
- **Agent names changed.** `navigation-link` is now `link`, and every Elements link reports `href` and `current` and
  offers `follow`. `collection-record` is removed; open a row with `open` on `collection-results`. A chart offers
  `inspect`, `select` and `dismiss`. Update any `allow` function that names the old components or actions.

### Behavior to check

- **One Tab stop per composite.** A table's row actions, the control row above a collection, a timeline's events, a
  waterfall's rows and a row chart with `selection` are each one Tab stop with arrow keys inside. Update tests that
  press Tab once per row.
- `CollectionToolbar` and `FilterChips` have `role="toolbar"` where they had `role="group"`.
- A selectable `DataTable` shows a header checkbox for every supplied row, and Shift with a click selects a range.
- `Waterfall` is a `treegrid`.
- The day pickers show one typed field per date unit instead of the browser's date field.
- `ToggleGroup` sizes to its content instead of stretching across a column.
- On bars and bridge columns the ink edge now means selected only. The band and the readout mark the inspected column.
- A bridge chart leaves out a value label that would touch another label. The value stays in the readout.

### Adopt

- **Change details.** These callbacks gained a second `details` argument with the reason, the source and `cancel()`:
  `Input` and `Textarea` `onValueChange`, a collection's `search.onChange` and `search.onSubmit`, a filter's `onChange`,
  `FilterChips` `onRemove`, a chart's `selection.onSelect`, `Waterfall` `onSelect`, a scatter range's `onChange`, and
  `DataTable` `onSortChange` and `onSelectionChange`. One-argument handlers keep working.
- **`SegmentedControl`** for one choice from a short row. Replace a `ToggleGroup` that forced a single value.
- **`rangeSelection`** on `LineChart` and `AreaChart` for a time range the reader draws, moves and resizes.
- **`history`** on `PromptInput` for Arrow Up recall. Command or Control with Enter always submits.
- New agent components: `message`, `viewer` and `chart-range`.

## 0.29

`ReportSection` is removed. Move its metric summary into the explanatory chart's `report.summary` or
`report.seriesValues`. Use `Stack` when the content already belongs to a region.
