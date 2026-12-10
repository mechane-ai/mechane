# Collections and workspaces

Import collection components from `@mechane-ai/elements/collections`, workspace archetypes from
`@mechane-ai/elements/layout`, and the shared stylesheet once. These components render supplied records and report
intent. The application owns requests, URL state, permissions and persisted preferences.

## Tables

Use `CollectionPage` for a primary list and `CollectionSection` (`layout="fill"` inside tabbed views) for a titled
collection inside a record or `WorkspacePage` tab. Both belong to `/collections`. Supply a local query for a complete
authorized dataset, or controlled query values and callbacks for a paged source. The composition supplies its own
title-row controls, accessible table, and read boundary — and when `CollectionSection` renders inside a tabbed
`WorkspacePage` or `RecordPage.View`, it automatically hoists its search, filter, and action controls into the top tab
bar (override with `showHeader`). Link every entity row to its full-page `RecordPage.View` detail route via required
`rowAction={{ href }}`. The catalog's `searchable-collection` recipe runs the ordinary composition.

For example, a local project collection declares its query alongside the columns.

```tsx
<CollectionPage
  title="Projects"
  columns={columns}
  read={{ state: 'ready', rows: projects }}
  getRowId={(project) => project.id}
  empty="No projects."
  rowAction={{ href: (project) => projectHref(project.id) }}
  query={{
    mode: 'local',
    search: (project) => project.name,
    filters: [{ id: 'status', label: 'Status', value: (project) => project.status }],
  }}
/>
```

Table cells own their inset within that region. A report chart can be inset while the breakdown reaches the section
edges. Dialogs, inspectors and structured message Cards have their own containing width. Keep collection controls and
pagination with their rows. Related report sections can remain stacked in page flow. Read-only reference tables
explaining nearby prose can use its reading column. Give an independent browsing or operational task its own destination
when that task needs separate search, paging or recovery. Related forms, finite breakdowns and selected-record details
can share a view.

[`DataTable`](https://github.com/mechane-ai/elements/blob/main/packages/collections/src/data-table.tsx) is reserved
strictly for small static breakdown or reference tables (`query={{ mode: 'static', reason }}`) without search or filter
toolbars. Use `CollectionPage` or `CollectionSection` for every searchable or filterable collection so query controls
attach to the title header or parent tab bar.

| Owner                                  | Query mode   | Use                                                                                                                                                      |
| -------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CollectionPage` / `CollectionSection` | `local`      | Supply the complete rows, a searchable string accessor and filter dimensions. mechane elements derives choices, filters rows and then applies windowing. |
| `CollectionPage` / `CollectionSection` | `controlled` | Supply current search and filter controls with change callbacks. The application queries the entire result and resets paging when criteria change.       |
| `DataTable`                            | `static`     | Give a concrete `reason` for a fixed breakdown or reference display without search or filters.                                                           |

To omit only search or only filtering on a collection, replace that capability with `{ reason: '…' }` and explain the
specific reason. Legacy standalone query primitives (`UnsafeDataTable`, `UnsafeTableQueryFrame`,
`useUnsafeLocalTableQuery`, `useUnsafeCollectionControls`, `UnsafeCollectionToolbar`, `UnsafeDisplayOptions`,
`UnsafeCollectionPagination`, `UnsafeCollectionEnd`, `UnsafeCollectionScroll`) live in `@mechane-ai/elements/unsafe`.
Standalone `FilterChips` is exported from `@mechane-ai/elements`. `Dialog.Popup` and `Popover.Popup` automatically reset
`QueryFrameContext` so tables inside overlays stay independent of any enclosing collection header. UI SDK exposes the
collection's query and filter choices through its `collection-query` primitive.

Prefer declarative `tableColumns.*` factories from `/collections` (`primary`, `text`, `status`, `badge`, `identifier`,
`copyId`, `number`, `timestamp`, `link`, and `unsafeCell` with `reason`). Keep `secondary` subtext short and scannable
(compact metadata or units, never multi-word prose sentences — enforced by `mechane/no-prose-in-table-secondary` and
`table-secondary-too-long`) and keep numeric and timestamp columns right-aligned with tabular numerals. Column IDs
remain stable when labels or visibility change. Each cell receives the caller's record type and can render ordinary
links and controls.

Columns keep a readable minimum width and scroll within the table on narrow screens. A column's optional `width` sets
its minimum in pixels for both the header and cells. Use it when the content needs a wider measure or a compact numeric
column. An overflowing viewport has a named keyboard scroll target. Horizontal overflow stays within the table.

Sortable columns require the controlled `sort` and `onSortChange` pair. Clicking a header cycles through ascending,
descending and no sort. Until the application supplies another sort value and row page, the displayed values remain
unchanged. Sort the entire query result before paging, with a unique row key as the final ordering field.

For a table with unsortable columns, use `satisfies` to check columns while preserving that none declares
`canSort: true`:

```tsx
import type { DataTableColumn } from '@mechane-ai/elements/collections';

type Item = { readonly id: string; readonly name: string };

const columns = [
  { id: 'name', label: 'Name', role: 'primary', cell: (item: Item) => item.name },
] satisfies ReadonlyArray<DataTableColumn<Item>>;
```

An explicit `ReadonlyArray<DataTableColumn<Item>>` annotation widens that information and requires the controlled sort
props. `satisfies` retains the precise column choices while checking their supported shape.

Check metadata shared by loaded and placeholder rows against `DataTableColumnLayout` at its definition. For a named
column map, use `satisfies Record<string, DataTableColumnLayout>` before spreading a column or calling `Object.values`.
Checking only the final array can silently accept obsolete properties inherited through those intermediate values.

Selection requires `selectedIds`, `onSelectionChange` and a label for each row's checkbox. Changes preserve selected IDs
outside the current page. Shift and a click select the range from the row chosen before, and the header checkbox selects
every supplied row. Individual cells can perform actions without turning a table row into a button.

`rowAction` is **required** on every `CollectionPage`, `CollectionSection`, and `DataTable`. Entity rows are clickable
by default: pass `rowAction={{ href }}` (for a real link to the full-page `RecordPage.View` route) or
`rowAction={{ onAction }}` (for a local button action); opt out explicitly with `rowAction={{ mode: 'static', reason }}`
only for static reference tables. Modified link clicks retain normal browser behavior. Other cell controls keep their
own actions, and text selection does not open the record. The record actions share one Tab stop on the UI SDK grid
focus. Arrow keys move by a row, Page Up and Page Down by ten, and Home and End reach the first and last supplied row.
The UI SDK virtualizer windows long tables, and the Tab stop's row stays mounted. `activeRowId` marks the inspected
record without changing selection. `onSortChange` and `onSelectionChange` receive the UI SDK change details after the
value. An agent reads the rows as items of `collection-results` and uses its `sort`, `select`, `open`, `previousPage`
and `nextPage` actions.

Mark columns `isSecondary` to hide them at the compact table breakpoint. `shouldTruncate` clips a cell within its
column; the full value should remain available through the record view. `hideCaption` and `hideHeaders` keep their
semantic labels available to assistive technology.

The optional `window` limits mounted rows within the supplied page. It does not fetch more records. The table retains
the focused row and its neighbors while scrolling, exposes logical row positions, and measures the caption and header
before positioning rows. Omit `window` for small pages. Use a native table for unusual spanning or grouped structures.

Set `window.height` to a pixel limit or `'fill'` inside a flex column with bounded height. `endContent` stays inside the
scroll region; `footer` stays outside it. Supply `onEndReached` only while another page is eligible to load. Pass
`pagination` directly on `CollectionPage`, `CollectionSection`, or `DataTable` with the result's position text and
explicit previous/next availability; pagination never guesses whether another page exists from the supplied row count.
Use `Details` and `DetailsPlaceholder` from `/collections` for key/value record metadata.

The [table stories](https://github.com/mechane-ai/elements/blob/main/packages/collections/src/data-table.stories.tsx)
demonstrate controlled selection, application-side sorting, an empty page and a windowed collection.

## Cards in columns

[`CardColumns`](https://github.com/mechane-ai/elements/blob/main/packages/collections/src/card-columns.tsx) shows
records as cards in named columns, such as tasks by state. The application supplies the columns, the records in display
order and a mapping onto a card's title, owner mark, status, metadata and actions. A card moves through a menu that
reports `onMoveCard`; the application decides which moves its rules allow with `moveTargets`, performs the move and
supplies new columns. Pass `status` for a pending or failed read so an unloaded column never reads as empty. There is no
drag and drop. Use `DataTable` to compare records across shared columns.

## Dates

Import date controls from `@mechane-ai/elements/forms/dates`.

[`Calendar`](https://github.com/mechane-ai/elements/blob/main/packages/forms/src/dates/calendar.tsx) uses UI SDK
Calendar for selection and keyboard navigation. It accepts civil dates as `{ year, month, day }` with one-based months.
Supply the locale, time zone, today and initial month explicitly. A range with `from` and no `to` is an unfinished
selection. The application converts inclusive dates to its API's timestamp boundaries.

[`DateRangePicker`](https://github.com/mechane-ai/elements/blob/main/packages/forms/src/dates/date-range-picker.tsx)
composes the shared popover, calendar and application-supplied range presets. See
[date controls](ui-controls.md#dates-and-reporting-periods) for the draft, commit and formatting rules.

## Commands

Import command controls and scoped bindings from `@mechane-ai/elements/navigation/commands`.

[`CommandPalette`, `ShortcutHint` and `useCommandShortcuts`](https://github.com/mechane-ai/elements/blob/main/packages/navigation/src/commands/command.tsx)
use the same application-owned action records. A command supplies its ID, label, eligibility and callback. The palette
composes the shared dialog and UI SDK Command. It does not register keyboard shortcuts by mounting.

Register shortcuts beside their action owner with `useCommandShortcuts`. Supply the smallest element or ref that
contains the action and an explicit `isEnabled` value. Disable the view's commands while an unrelated modal is open.
Bindings ignore text fields, consumed events and key repeats. Events from a nested modal only reach commands owned
inside that modal. Disabled commands and unmounted owners leave no active registrations.

Define a shortcut once with its logical `key` and modifier flags. `mod` means Command on macOS and Control elsewhere.
`ShortcutHint` derives its platform label from that definition through UI SDK shortcuts. Its server snapshot matches
hydration before the client resolves the actual platform. The palette uses the same hint. Give each shortcut one
eligible owner in its scope. A handled event stops before an ancestor can act on it.

Choose bindings that preserve browser and assistive-technology commands. Native typing, list navigation and overlay
dismissal remain owned by the controls. The
[command story](https://github.com/mechane-ai/elements/blob/main/packages/navigation/src/commands/command.stories.tsx)
shows a scoped palette opener and an unavailable action.

## Split workbenches and collection controls

Use `WorkbenchPage` / `Workbench` (with `WorkbenchScroll`, `WorkbenchFooter`, and its `inspector` slot) from
`@mechane-ai/elements/layout` when a workflow genuinely requires simultaneous context across split panes (such as
scrubbing a trace timeline beside its `Details` panel). Low-level `UnsafeResizable` lives in
`@mechane-ai/elements/unsafe`.

`CollectionPage` and `CollectionSection` own search disclosure, filter picking, applied chips, scoped Find shortcuts,
and focus restoration internally as one UI SDK toolbar (single Tab stop with arrow-key movement across chips, Find, and
Filters). When hosted inside a tabbed `WorkspacePage` or `RecordPage.View`, `CollectionSection` hoists those controls
into the top tab bar automatically. Legacy standalone hooks and toolbars (`useUnsafeCollectionControls`,
`UnsafeCollectionToolbar`) live in `@mechane-ai/elements/unsafe`.
