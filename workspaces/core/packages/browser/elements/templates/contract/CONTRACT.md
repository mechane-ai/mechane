---
name: mechane-elements
description:
  Build every application route with closed Mechane Elements 0.100.0 page archetypes, clickable tables, persistent
  cached reads, and automated verification.
governs:
  - 'src/**/*.ts'
  - 'src/**/*.tsx'
  - '!src/**/*.test.ts'
  - '!src/**/*.test.tsx'
---

# Mechane Elements

## Compose every route from closed page archetypes with top full-width sticky tabs and zero unsafe imports.

Stated by Mechane Elements 0.100.0 on 2026-12-08.

Mount one `AppShell` around the router outlet and wrap the application root in `ThemeProvider` from
`@mechane-ai/elements/theme` so portaled overlays inherit light and dark themes. Build every route with exactly one of
the five closed page archetypes and never nest page archetypes inside each other:

| Route role                                             | Archetype                     | Entry                              |
| ------------------------------------------------------ | ----------------------------- | ---------------------------------- |
| Primary searchable or filterable list                  | `CollectionPage`              | `@mechane-ai/elements/collections` |
| Full-page record detail with back link                 | `RecordPage.View`             | `@mechane-ai/elements/layout`      |
| Overview, analytics, or multi-view workspace           | `WorkspacePage`               | `@mechane-ai/elements/layout`      |
| Simultaneous-context split pane (e.g. trace + details) | `WorkbenchPage` / `Workbench` | `@mechane-ai/elements/layout`      |
| Centered single-column task (sign-in, confirmation)    | `FocusPage`                   | `@mechane-ai/elements/layout`      |

Cap each screen or active tab to 1–2 blocks (one primary surface, or one inset summary strip paired with one primary
surface). Move additional views into unified top full-width sticky tabs (`kind: 'tabs'` or `kind: 'route-tabs'`, minimum
2 tabs) on `WorkspacePage` or `RecordPage.View`, or onto separate sidebar routes.

Keep tabbed `RecordPage.View` headers flush above the tab bar: render zero `description`, `metrics`, or `hero` blocks
above tabs; put compact identity metadata (`Status`, `Badge`, `CopyValue`, `Timestamp`) in `meta`, and place overview
metrics or media inside the first tab.

Let archetypes own bleed and spacing: render tables and collections full-bleed (`bleed: 'full'` or `CollectionPage` /
`CollectionSection`), charts and grids in `bleed: 'inset'`, and prose or forms in `bleed: 'reading'`. Inside a tabbed
`WorkspacePage` or `RecordPage.View`, let `CollectionSection` hoist its search, filter, and action controls into the top
tab bar automatically. Never wrap tables, metrics, or charts in bordered cards, never add inline `style` or ad-hoc
layout `className` utilities, and keep `@mechane-ai/elements/unsafe` imports at zero (or strictly ratcheted with
`--max-unsafe=<N>` during an explicit migration).

```tsx
import { CollectionSection, Details, DetailsPlaceholder } from '@mechane-ai/elements/collections';
import { RecordPage } from '@mechane-ai/elements/layout';

<RecordPage.View
  backLabel="Runs"
  backHref="/runs"
  read={runRead}
  placeholder={<DetailsPlaceholder rows={4} />}
  render={(run) => ({
    title: run.name,
    meta: <Status tone={run.tone}>{run.status}</Status>,
    freshness: runFreshness,
    body: {
      kind: 'tabs',
      label: 'Run sections',
      items: [
        { id: 'overview', label: 'Overview', bleed: 'inset', content: <Details items={run.details} /> },
        { id: 'artifacts', label: 'Artifacts', bleed: 'full', content: <CollectionSection {...artifactsProps} /> },
      ],
    },
  })}
/>;
```

## Make entity table rows clickable by default and keep cell subtext short and aligned.

Stated by Mechane Elements 0.100.0 on 2026-12-08.

Use `CollectionPage` or `CollectionSection` for every searchable or filterable list so query controls attach to the
title header or parent tab bar; reserve standalone `DataTable` strictly for small static breakdowns
(`query={{ mode: 'static', reason }}`).

Pass `rowAction` on every `CollectionPage`, `CollectionSection`, and `DataTable`. Link entity rows to their full-page
`RecordPage.View` route with `rowAction={{ href }}` (or `rowAction={{ onAction }}` for non-route activation) instead of
opening right-edge slide-out drawers over lists. Opt out only for genuinely static reference tables with
`rowAction={{ mode: 'static', reason: '…' }}`.

Define columns with `tableColumns.*` from `@mechane-ai/elements/collections` (`primary`, `text`, `status`, `badge`,
`identifier`, `copyId`, `number`, `timestamp`, `link`). Keep `secondary` subtext short and scannable (compact
identifiers, models, or units—never multi-word prose sentences or descriptions) and keep numeric and timestamp columns
right-aligned with tabular numerals.

```tsx
import { CollectionPage, tableColumns } from '@mechane-ai/elements/collections';

const columns = [
  tableColumns.primary({ id: 'name', label: 'Run', text: (r: Run) => r.name, secondary: (r: Run) => r.model }),
  tableColumns.status({ id: 'status', label: 'Status', value: (r: Run) => r.status, tone: (r: Run) => r.tone }),
  tableColumns.number({
    id: 'cost',
    label: 'Cost',
    value: (r: Run) => r.costUsd,
    format: { style: 'currency', currency: 'USD' },
  }),
  tableColumns.timestamp({
    id: 'updated',
    label: 'Updated',
    ms: (r: Run) => r.updatedAtMs,
    format: 'relative',
    tooltip: true,
  }),
];

<CollectionPage
  title="Runs"
  columns={columns}
  getRowId={(run) => run.id}
  read={runsRead}
  freshness={runsFreshness}
  empty="No runs."
  query={{ mode: 'local', search: (run) => `${run.name} ${run.model}`, filters: [] }}
  rowAction={{ href: (run) => `/runs/${run.id}` }}
/>;
```

## Back page reads with a persistent client cache and omit manual Refresh buttons.

Stated by Mechane Elements 0.100.0 on 2026-12-08.

Store page reads in a persistent client cache (`@tanstack/db`, `@tanstack/query-core`, or `@tanstack/react-query`)
rather than ephemeral component-local `useState` + `useEffect` fetches. Revisiting a previously loaded route or pressing
Back must render cached data on the first frame with zero skeleton flash.

Wrap async surfaces in `ReadView` from `@mechane-ai/elements/feedback` (or pass `read` directly to `RecordPage.View`,
`CollectionPage`, or `CollectionSection`) with a geometry-matching placeholder (`WorkspacePagePlaceholder`,
`DataTablePlaceholder`, `DetailsPlaceholder`, `ConversationPlaceholder`, `FieldPlaceholder`, `ChartPlaceholder`,
`MediaViewerPlaceholder`, or `Metric isLoading`) so cold loads settle with zero layout shift. Never flash `"None"`, `0`,
or `EmptyState` while data is pending.

Never place a manual `Refresh`, `Reload`, or `Refetch` button in a page header or toolbar. Keep background refreshes
quiet over retained content, surface subscription status with `Freshness` (`freshness` prop on archetypes), and expose
`Retry` only inside inline failure states (`ReadView` initial or stale-data error banner, `EmptyState`, or `Freshness`
when `stale` or `offline`).

## Verify static grammar, rendered DOM structure, and zero-flash route revisits in CI.

Stated by Mechane Elements 0.100.0 on 2026-12-08.

Default automated CI and local UI verification uses the static AST checker plus synchronous JSDOM checks (keeping
inner-loop checks under 5 seconds without launching Chromium):

Run the static AST checker across application source with zero unsafe imports (or an explicit ratcheted cap during
migration):

```sh
pnpm exec mechane-elements-check src
```

Assert rendered DOM structure synchronously in Vitest/JSDOM tests with `verifyMechaneDocument`, and assert zero skeleton
flash across route round-trips with `verifyNavigationNoFlash` / `assertNoNavigationFlash` from
`@mechane-ai/elements/verify`:

```ts
import { assertNoNavigationFlash, formatVerifyReport, verifyMechaneDocument } from '@mechane-ai/elements/verify';

const report = verifyMechaneDocument(container);
expect(report.isPassed, formatVerifyReport(report)).toBe(true);

// After navigating from /runs -> /runs/123 -> back to /runs:
assertNoNavigationFlash(container);
```

Playwright browser verification (`verifyMechanePage`) is strictly optional and reserved for manual or release-only
visual/layout qualification when a regression cannot be detected by static AST checks and JSDOM verification.
