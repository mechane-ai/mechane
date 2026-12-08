---
name: use-elements
description:
  Build React pages with Mechane Elements. Use when adding or changing UI in an app that has `@mechane-ai/elements`
  installed, such as a table, report, chart, form, workspace shell, conversation, or agent access.
---

# Build with Elements

## Look it up in the installed version

From the app with `@mechane-ai/elements` installed, look up the user's task:

```sh
pnpm exec mechane-elements-catalog "searchable table with filters"
```

The answer is JSON for the installed version: the matching recipes, the best recipe's TSX, and its public imports. Start
from that TSX. The same example runs in the Elements Storybook under **Recipes**.

Look up one component by its export name, without spaces:

```sh
pnpm exec mechane-elements-catalog segmentedcontrol
```

Each match names its import path and its declaration file inside the package. Read that declaration for the props and
callbacks. Do not guess a prop from another library. The same index is at `@mechane-ai/elements/catalog.json`.

## Set up once

- Import `@mechane-ai/elements/styles.css` once at the app entry. Ordinary React apps need no StyleX compiler.
- Spread `themeProps.light` or `themeProps.dark` from `/theme` onto the document root, so portaled menus and dialogs
  inherit the theme. The app stores the preference. The spread is a `className`: a later `className` on the same element
  replaces it silently, so give the theme its own element or join the class names (see
  [styling](references/styling.md)).
- Mount one `Toaster` from `/feedback` at the root when the app reports outcomes with `toast`.
- Supply the app's own reset and fonts. See [styling](references/styling.md) for layers, tokens and a nonce policy.

## Who owns what

Elements owns the interaction, focus, keyboard, announcements and appearance. The app owns routes, data, authorization,
persistence and every asynchronous operation.

- Pass a controlled value with its change callback, or an uncontrolled default. Never both.
- A change callback receives the value, then the change details. `details.reason` names what happened and
  `details.source` says whether a pointer, the keyboard, an agent or code caused it.
- Pass pending, failed and ready states in. A click or a resolved request does not mean the operation completed.
- Import from the family that owns the interaction. Do not import `@ui-sdk/react` beside Elements for the same control.
- Use a named `variant`, `tone` or `density`. There is no size, padding or radius prop. `xstyle` takes placement only,
  such as width or alignment.

## Start with the 5 page archetypes

Every screen uses one of five closed page archetypes inside `AppShell`. Pick the archetype first, then pick a domain kit
or surface to place inside it.

| The screen needs                                               | Use                                                                                 | Read                                     |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------- |
| A primary searchable/filterable list (drill down to a record)  | `CollectionPage` from `/collections` (`rowAction={{ href }}` -> `RecordPage`)       | [collections](references/collections.md) |
| One record's detail view with a shareable URL and back link    | `RecordPage.View` (or `RecordPage.Layout` + `RecordPage.Body`) from `/layout`       | [workspace](references/workspace.md)     |
| An overview, analytics, or multi-view workspace (`1–2` blocks) | `WorkspacePage` from `/layout` (`body`: `single`, `summary-and-surface`, or `tabs`) | [workspace](references/workspace.md)     |
| Simultaneous context while scrubbing a trace or timeline       | `Workbench` + `Inspector` / `Details` from `/layout` & `/collections`               | [workspace](references/workspace.md)     |
| A single focused task (sign-in, onboarding, confirmation)      | `FocusPage` from `/layout`                                                          | [workspace](references/workspace.md)     |

**Non-negotiable layout & interaction defaults:**

- **No manual Refresh buttons.** Live reads update quietly; expose `Retry` only inside inline failure states
  (`ReadView`, `EmptyState`, or a collection header failure popover). `WorkspacePage` and `RecordPage.View` `PageAction`
  reject `Refresh` / `Reload` / `Refetch` labels.
- **1–2 blocks per view.** Cap each screen or tab to 1 primary surface (optionally paired with 1 summary strip). Put
  additional views in `WorkspacePage` `body={{ kind: 'tabs', ... }}` (`>= 2` tabs) or separate sidebar routes.
- **Intrinsic geometry, zero card bloat.** Never wrap tables, metrics, or charts in bordered cards or manual insets.
  `CollectionPage` and `CollectionSection` span full width with header-fused search/filters; `RecordPage.Body` applies
  its own inset; `WorkspacePage` controls `bleed: 'inset' | 'full'`.
- **Escape hatch:** Legacy low-level primitives (`UnsafePageLayout`, `UnsafePageSection`, `UnsafePageInset`,
  `UnsafePanel`, `UnsafeDataTable`, `UnsafeSectionHeading`, `UnsafeTabs`, `UnsafeDrawer`, etc.) live exclusively in
  `@mechane-ai/elements/unsafe` and require a non-empty `reason` prop.

## Pick the block or kit

| The page needs                                         | Use                                                                                                             | Read                                                     |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| A run, evaluation, research, service or feature view   | A kit from `/kits/training`, `/kits/evaluation`, `/kits/research`, `/kits/operations`, `/kits/interpretability` | [kits](references/kits.md)                               |
| An app frame with pinned rail, sidebar and phone nav   | `AppShell` (`rail`, `sidebar`, `sidebarControls`, `railFooter`, `bottomBar`) from `/layout`                     | [workspace](references/workspace.md)                     |
| A searchable/filterable list inside a record or tab    | `CollectionSection` from `/collections` (header-attached search & filters)                                      | [collections](references/collections.md)                 |
| A small static breakdown or reference table            | `DataTable` (`query={{ mode: 'static', reason }}`) and `tableColumns` from `/collections`                       | [collections](references/collections.md)                 |
| Records as cards in columns by state (a kanban board)  | `CardColumns` with `onMoveCard` from `/collections`                                                             | [collections](references/collections.md)                 |
| Async pending, empty, failed, and live refresh states  | `ReadView` / `ReadState<T>`, `AsyncRegion`, `LoadingScope`, `EmptyState`, `Toaster` / `toast` from `/feedback`  | [reports](references/reports.md)                         |
| Fields, choices, dates, files, a save                  | `Field`, the `/forms` controls, `FormActions`, `ConfirmButton`                                                  | [forms](references/forms.md)                             |
| A trend, comparison, distribution or relationship      | One chart from a `/charts/*` entry (`ChartPlaceholder` while pending)                                           | [charts](references/charts.md)                           |
| A figure an agent or a server writes as JSON           | `Figure`, `validateFigureSpec`, `describeFigure` and `chartGuide` from `/charts/figure`                         | [figures](references/figures.md)                         |
| Page focus, zero-card layout, anti-slop copy           | Flat `MetricGrid`, `WorkspacePage` tabs, `CollectionPage`, concise titles                                       | [editorial restraint](references/editorial-restraint.md) |
| An explorable essay, a lesson, a moving diagram        | `/lesson`, `/scene`, `/article` and `/mdx`, planned with `/lesson/spec`                                         | [teaching](references/teaching.md)                       |
| A command menu, a decision, an anchored panel          | `Menu`, `AlertDialog`, `Dialog`, `Popover`, `Tooltip` from `/overlays`                                          | the catalog                                              |
| Route destinations or in-record content tabs           | `PageNavigation` for route links, `ContentTabs` (or `WorkspacePage` `tabs`) for panels                          | [workspace](references/workspace.md)                     |
| A transcript, a prompt, tool activity, approvals       | `Conversation`, `Message`, `PromptInput`, `Approval`                                                            | [conversations](references/conversations.md)             |
| Emoji reactions on a message                           | `MessageReactions` in `Message`'s `reactions` slot                                                              | [conversations](references/conversations.md)             |
| Markdown, source, a diff, a file tree, a log, playback | `/content/markdown`, `/content/code`, `/content/diff`, `/content/tree`, `/content`                              | the catalog                                              |
| A model or browser agent that reads and acts           | `createAgent` and `registerTools` from `/agent`                                                                 | [agent access](references/agent.md)                      |

## Start from a recipe

- **Workspace dashboard.** Look up `workspace-report` for linked charts, metrics and a drill-down table inside a
  `WorkspacePage` and `AppShell`. Look up `workspace-files` for loading, empty and detail views, or `session-timeline`
  for agent activity. Each recipe's catalog entry names a runnable Storybook example.
- **Research history.** Start with `research-history` for a `StreamTimeline` of linked milestones and observed
  intervals. Each lane carries its regular-weight label on the time axis. Supply the two times for a recorded interval
  and the launch destination when available. Keep loaded rows visible during backfill and restore the time window, row
  and source focus on Back. See [timeline composition](references/charts.md#timeline).
- **Searchable collection.** Start with the `searchable-collection` recipe. `CollectionPage` owns its heading,
  header-fused search/filter controls and read boundary, and `tableColumns` defines single-line columns cleanly. Supply
  all authorized rows for local search, or a controlled query for paged data. Link each record to its full-page
  `RecordPage` detail route via `rowAction={{ href }}` and restore the query and position on Back. Do not open
  right-edge slide-out inspector drawers or list pop-out panels over a collection, and keep full collection lists
  separate from KPI/chart dashboards.
- **Multi-view workspace.** Mount `AppShell` around the router outlet and put `WorkspacePage` on each overview or
  analytics route. Use `body={{ kind: 'summary-and-surface', summary, surface, bleed: 'full' | 'inset' }}` for a metric
  strip above one primary surface, or `body={{ kind: 'tabs', label, tabs }}` (`>= 2` tabs) when a destination holds
  multiple views. Put the workspace picker in `AppShell.sidebarControls`.
- **Linked figures.** Give each model, run or series one id. Wrap the figures in `ToneScope` and `ChartLink` so a thing
  keeps one hue and inspecting it in one figure marks it in the others.
- **Recorded simulation.** Use the `recorded-motion` recipe and the [research kit](references/kits.md) for a draggable
  spatial replay, named moments and matching stills.
- **A chart you cannot name.** Read `chartGuide` from `/charts/figure`, or the chooser in
  [charts](references/charts.md). It lists all 50 registered charts by family, with when to use each one.
- **Allocation report.** Show how one total divides with a parts strip above one explanatory chart. Give each part one
  tone everywhere.
- **Consequential form.** The owner validates and submits the draft. Use the shared confirmation and pending states,
  mark sensitive input at its source, and keep the draft available when the save fails.

For a task outside the recipes, search the catalog for a public component and compose it with the archetypes above. In a
running Elements Storybook, an MCP client can also discover components and examples at `/mcp`.

## Before you finish

1. Run the static guardrail CLI on your app source:

   ```sh
   pnpm exec mechane-elements-check src
   ```

   It checks `no-refresh-button`, `max-blocks-per-view`, `no-detached-table-query`, `no-panel-card-bloat`,
   `no-unsafe-without-reason`, and `no-inline-style` (plus flags `@mechane-ai/elements/unsafe` imports unless
   `--allow-unsafe` is passed during migration).

2. Run live DOM geometry verification in Playwright tests with `verifyMechanePage(page)` and
   `formatVerifyReport(report)` from `@mechane-ai/elements/verify`.
3. Check the page with the `review-elements` skill: keyboard alone, every read state, a phone width, the dark theme, and
   what an agent sees. Check an explorable essay with the `review-explainer` skill too. After a package upgrade, follow
   the `upgrade-elements` skill.
