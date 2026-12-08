# Tables and collections

Import from `@mechane-ai/elements/collections`. The components render supplied records and report intent. The
application owns requests, URL state, permissions and saved preferences.

## Header-fused queries: `CollectionPage` and `CollectionSection`

Every searchable or filterable list MUST use `CollectionPage` (for a full-width primary route) or `CollectionSection`
(inside a record or a `WorkspacePage` tab). Both attach search and filter controls directly to the title header, own
pending geometry and focus, and expose scoped Find shortcuts automatically. Start with the installed catalog's
`searchable-collection` recipe.

```tsx
import { CollectionPage, tableColumns } from '@mechane-ai/elements/collections';

const columns = [
  tableColumns.primary({ id: 'name', label: 'Project', text: (p: Project) => p.name }),
  tableColumns.status({ id: 'status', label: 'Status', value: (p: Project) => p.status, tone: (p: Project) => p.tone }),
  tableColumns.timestamp({ id: 'updated', label: 'Updated', ms: (p: Project) => p.updatedAtMs }),
];

<CollectionPage
  title="Projects"
  columns={columns}
  getRowId={(project) => project.id}
  read={{ state: 'ready', rows: projects }}
  empty="No projects."
  query={{
    mode: 'local',
    search: (project) => project.name,
    filters: [{ id: 'status', label: 'Status', value: (project) => project.status }],
  }}
  rowAction={{ href: (project) => projectHref(project.id) }}
/>;
```

Choose the query mode on `CollectionPage` or `CollectionSection`:

| Query mode   | Use it when                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| `local`      | The app holds every authorized row. Supply a search accessor and filter dimensions; the view filters.  |
| `controlled` | A server pages the rows. Supply search and filter values with callbacks, and reset the page on change. |

To leave out only search or only filters on a collection, replace that capability with `{ reason: '…' }`. For a paged
source, apply search, filters and sort to the whole result before the server takes a page, with a unique key as the last
sort field.

## Static breakdowns: `DataTable`

Standalone `DataTable` is strictly static (`query={{ mode: 'static', reason: '…' }}`) for small finite breakdown or
reference tables that do not need search or filters. Passing `local` or `controlled` queries to `DataTable` is a type
error and is rejected by `mechane-elements-check` — use `CollectionPage` or `CollectionSection` instead so query
controls never render as a detached toolbar.

## Columns and `tableColumns`

Prefer the declarative `tableColumns` factories from `/collections` (`primary`, `text`, `status`, `copyId`, `number`,
`timestamp`, `link`). They enforce single-line truncation, tabular numerals, right-aligned numbers and timestamps, and
non-wrapping copyable IDs.

For custom cells or sortable columns, define `DataTableColumn<Row>` entries with a semantic `role` (`primary`, `text`,
`status`, `number`, `timestamp`, or `actions`) and check the array with `satisfies`:

```tsx
const columns = [
  { id: 'name', label: 'Name', role: 'primary', canSort: true, cell: (item: Item) => item.name },
] satisfies ReadonlyArray<DataTableColumn<Item>>;
```

An explicit type annotation widens the columns and requires controlled sort props. A column with `canSort: true` needs
`sort` and `onSortChange`, and the app sorts the rows.

- Rows are 48px and text truncates. Set `rowSizing="content"` for records that need several lines.
- Use `DataTableText` for a primary string with an optional second line.
- Mark a column `isSecondary` to hide it at the compact breakpoint.
- **Intrinsic geometry:** The table owns its cell insets and spans edge-to-edge. Never wrap a table or collection in a
  bordered card (`UnsafePanel`) or a manual inset (`UnsafePageInset`).

## Opening, selecting, paging and refreshing

- `rowAction` makes a record openable. Full-page `RecordPage` drill-down is mandatory for collection lists: supply
  `href` for a real link to the record's route so users can copy the URL, open another tab, and return to their place.
  Do not open a right-edge slide-out drawer or pop-out inspector panel over a `CollectionPage`. Other cell controls keep
  their own actions. `activeRowId` marks the active record without changing selection.
- Selection needs `selectedIds`, `onSelectionChange` and a label for each row's checkbox. Shift and a click select a
  range, and the header checkbox selects every supplied row.
- `CollectionPagination` takes the position text and explicit previous and next availability. Never infer another page
  from the row count.
- `window` limits the mounted rows of a long page. It does not fetch. Use `CollectionEnd` for loading more, with its
  ready, loading, retry and complete states.
- **No manual Refresh buttons.** Live reads update quietly while keeping authorized rows in place
  (`read.state === 'pending'` with `rows`). Expose `Retry` only inside inline failure states
  (`read={{ state: 'failed', failure, rows }}` renders an inline failure on cold load or a header failure popover when
  retaining rows). Clear rows when switching destination, workspace or viewer.
- **1–2 blocks per view.** Keep each primary collection on its own route; when a workspace combines a summary and a
  breakdown or multiple collections, use `WorkspacePage` (`summary-and-surface` or `tabs`).

## What the keyboard does

- The title-row search and filter controls form one toolbar: Tab enters it once, and arrow keys move between chips,
  find, filters and display options. Do not add a second Tab stop or a custom key handler around it.
- The row actions of a table share one Tab stop. Arrow keys move by a row, Page Up and Page Down by ten, and Home and
  End reach the first and last supplied row.
- `Timeline` events share one Tab stop, and arrow keys move between them. Links inside an event keep their own stops.
- Register a shortcut with `useCommandShortcuts` from `/navigation/commands`, beside the action's owner, with an
  explicit `isEnabled`. `CommandPalette` lists the same action records and registers nothing by mounting.

## Cards in columns

Use `CardColumns` for records grouped by a state the reader moves them between, such as tasks. Use `CollectionPage` or
`DataTable` when records are compared across shared columns, and `Timeline` for events in time order.

```tsx
<CardColumns
  label="Tasks by state"
  locale="en-US"
  columns={states.map((state) => ({
    id: state.id,
    title: state.title,
    items: tasks.filter((t) => t.state === state.id),
  }))}
  getCardId={(task) => task.id}
  getCard={(task) => ({
    title: task.title,
    href: `/tasks/${task.id}`,
    status: <Badge tone={task.tone}>{task.stateTitle}</Badge>,
    meta: <Timestamp dateTime={task.updated} label={task.updatedLabel} />,
    moveTargets: task.allowedStates,
  })}
  onMoveCard={({ item, toColumnId }) => requestMove(item.id, toColumnId)}
/>
```

- The app filters and orders the records into columns, in display order. `CardColumns` neither sorts nor counts for you.
- `onMoveCard` reports a request. Nothing moves until the app supplies new `columns`, so show a pending or failed move
  in the card's `status` or `actions`. Leave `onMoveCard` out for a read-only board.
- `moveTargets` lists the column ids a card may move to. The app computes it from its rules. An empty list removes the
  card's move control.
- Pass `status="pending"` or `"failed"` while the read is not ready. A column with no cards then shows a placeholder or
  an error and a dash for its count, never an empty message. Cards already supplied stay visible during a refresh.
- `columnHeight="bounded"` (the default) caps each column and scrolls its cards. `"fill"` takes the height of the
  parent.
- There is no drag and drop. Each card's move button is its own Tab stop, so a board with many cards has many stops.
- Take every word through `labels`, and pass `empty` on a column that needs its own empty text.

## A selected record

Full-page `RecordPage` drill-down is the default destination for every collection row click-through. Do not attach
right-edge slide-out drawers or pop-out side panels to a `CollectionPage`, and keep full collection lists on their own
route separate from KPI/chart dashboards. Reserve `Workbench` or `Inspector` strictly for specialized
simultaneous-context tasks (such as inspecting a span while scrubbing a trace timeline), where `Inspector` puts the list
in `master` and the selected record in `detail` and updates `revealKey` on selection change. `Details` renders labeled
fields. `Metric` and `MetricGrid` summarize a record or a period; always pass `isLoading` while pending to reserve their
height without flashing `0` or `"None"`. `Timestamp` takes an ISO datetime and a label the app formatted with an
explicit locale and time zone.
