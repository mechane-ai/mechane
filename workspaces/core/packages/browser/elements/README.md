# Elements by Mechane

React components for applications, AI interfaces, and analytical graphics. Elements combines compact typography, square
surfaces, shared visual tokens, and accessible interactions. Mechane's Console consumes the same package. Components
receive values and callbacks; applications own routing, data, identity, and persistence.

Interactive Elements use the UI SDK React primitives or compose other Elements. StyleX owns their appearance.
Applications import the Elements family that owns the interaction. When adding a control, start with the matching family
and its Storybook example. Keep focus, value changes, and dismissal with one primitive. Native links retain browser
navigation and modifier-key behavior.

## Build with an agent

The package ships skills that teach a coding agent this library, matched to the installed version. Copy them into the
agent's skills directory from a project with Elements installed:

```sh
pnpm exec mechane-elements-catalog --install-skills .claude/skills
```

Use `.agents/skills` or another directory for an agent that reads skills from there. Run the command again after each
upgrade; it replaces the six skills with the new version's copies.

| Skill                                                | Use it to                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------ |
| [use-elements](skills/use-elements/SKILL.md)         | Choose components and build a page, with a guide for each family.        |
| [review-elements](skills/review-elements/SKILL.md)   | Check a page by keyboard, read state, width, theme and agent access.     |
| [upgrade-elements](skills/upgrade-elements/SKILL.md) | Move an app to a new version, with the changes each release needs.       |
| [plan-lesson](skills/plan-lesson/SKILL.md)           | Plan an explorable essay as a checked lesson plan before writing code.   |
| [write-explainer](skills/write-explainer/SKILL.md)   | Write the essay from a valid plan with the teaching layers.              |
| [review-explainer](skills/review-explainer/SKILL.md) | Review an essay as a learner, in all four views.                         |
| [extend-elements](skills/extend-elements/SKILL.md)   | Change the library itself. It stays in the package and is not installed. |

An agent without skills can read the same files in place. Add one line to its instructions file, such as `AGENTS.md`:
"Before building UI, read `node_modules/@mechane-ai/elements/skills/use-elements/SKILL.md`."

Find a recipe by task, or a component by its export name:

```sh
pnpm exec mechane-elements-catalog "searchable table with filters"
pnpm exec mechane-elements-catalog segmentedcontrol
```

The catalog connects a task to the example's TSX, public imports, and rendered Storybook story, and a component to its
import path and declaration file. Read the same index programmatically at `@mechane-ai/elements/catalog.json`. When
running the local Elements Storybook, connect an MCP client to `http://localhost:6006/mcp` to explore the examples while
developing.

## Enable an agent in an app

Create the bridge at browser startup. A host integrating its own model can use the tool definitions in `agentTools`. To
expose tools to the browser through WebMCP, call `registerTools` explicitly and keep its cleanup function:

```ts
import { createAgent, registerTools } from '@mechane-ai/elements/agent';
import type { AgentAction } from '@mechane-ai/elements/agent';

const allow = (step: AgentAction) =>
  step.confirm === undefined && step.component === 'collection-query' && step.action === 'setQuery';

const agent = createAgent({ allow });
const unregister = registerTools(agent, { allow });
// Call unregister() when the host ends this integration.
```

This example permits changing a collection search. A host can query or snapshot mounted components to discover their
available actions. After requesting a change, read the resulting state, including pending or error feedback from the
data owner. Keep credentials and private values out of observable labels, descriptions, and results. The application
authorizes data reads and mutations on the server.

| What the agent needs    | What to look for in the mounted UI                                                                                                                                                                                                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Find and open a record  | Use the named `collection-query`, then re-read `collection-results` until its `status` is `ready`. A pending or failed read can retain the previous rows. Each item is a row named as a reader sees it. Use the `open`, `sort`, `select`, `previousPage` and `nextPage` actions of `collection-results`. |
| Know where the user is  | Read the `page-title`, current `link` or tab, and the active surface heading at the reading position.                                                                                                                                                                                                    |
| Inspect a chart or file | Query chart or tree items for the visible label and identifier. Read the chart's formatted `readout` after inspection. After selection, query the `Details` view's labeled `detail-field` entries.                                                                                                       |
| Complete a form         | Use visible field validation and `form-status` for pending, error, or success. Use `Field.Root isSensitive` to hide sensitive labels, values, and validation from the bridge. Gate consequential mutations with `ConfirmDialog` or `PageAction` `kind: 'destructive'`.                                   |

## Install

Install [Elements from npm](https://www.npmjs.com/package/@mechane-ai/elements). React and React DOM are peer
dependencies. TypeScript consumers also supply the optional `@types/react` peer so declarations resolve in isolated
builds without relying on hoisted development dependencies.

```sh
pnpm add @mechane-ai/elements react react-dom
```

Load the stylesheet once, wrap your app in `ThemeProvider`, and mount one `AppShell` around your router outlet:

```tsx
import '@mechane-ai/elements/styles.css';
import { Toaster } from '@mechane-ai/elements/feedback';
import { AppShell } from '@mechane-ai/elements/layout';
import { ThemeProvider } from '@mechane-ai/elements/theme';

export function App({ children }: { readonly children: React.ReactNode }) {
  return (
    <ThemeProvider>
      <AppShell rail={rail} sidebar={sidebar}>
        {children}
      </AppShell>
      <Toaster />
    </ThemeProvider>
  );
}
```

Elements supplies compiled ESM, TypeScript declarations, and CSS. Ordinary React consumers need no StyleX compiler.
Applications install their own reset and fonts. Put reset rules in the `reset` CSS layer. Elements and consumer StyleX
rules share the compiler's ordered `priority` layers. Keep those layers at the top level: wrapping Elements in another
layer lets consumer base declarations override component hover and focus states. Packaged token defaults and themes use
`priority1`; ordinary unlayered application rules can override the package. Consumer-generated themes follow their own
emitted layers and selector specificity.

The package also ships a ready-to-copy Tenet `0.50.1` repository contract at
`node_modules/@mechane-ai/elements/templates/contract/CONTRACT.md` for downstream apps
(`.contracts/mechane-elements/CONTRACT.md`).

## Imports

Every path below belongs to `@mechane-ai/elements`. There is one package, version, and stylesheet.

| Entry                    | Responsibility                                                                                                                                                                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Root                     | `Button`, `IconButton`, `TextButton`, `TextLink`, `RouteLink`, `LinkCard`, `ActionCallout`, `FilterChips`, `Row`, `Stack`, `Divider`, text/status/badge, `Accordion`, `Collapsible`, `Avatar`, `AgentAvatar`, and `CopyValue`.                                                 |
| `/forms`                 | `Field`, `Input`, `Textarea`, `SelectControl`, `Combobox`, `Checkbox`, `RadioGroup`, `SegmentedControl`, `Switch`, `ToggleGroup`, `NumberField`, `Slider`, `FilePicker`, `AgentAvatarPicker`, `FormActions`, `FormStatus`, `SettingsSection`, `SettingsRow`, and `TokenInput`. |
| `/forms/dates`           | `Calendar`, `DatePicker`, `DateRangePicker`, `MonthPicker`, `MonthRangePicker`, and `EventMonth`.                                                                                                                                                                              |
| `/overlays`              | `AlertDialog`, `ConfirmDialog`, `Dialog`, `Menu`, `Popover`, `Preview`, and `Tooltip`.                                                                                                                                                                                         |
| `/feedback`              | `ReadView` (`ReadState`, `mapReadState`, `combineReadStates`), `Freshness`, `LoadingScope`, `EmptyState`, `Progress`, `Meter`, `Toaster`, and `toast`.                                                                                                                         |
| `/navigation`            | `PageNavigation`, `PageNavigationPlaceholder`, `Breadcrumb`, `SkipLink`, `Kbd`, and `isCurrentPageClick`.                                                                                                                                                                      |
| `/navigation/commands`   | `CommandPalette` and scoped application-owned `useCommandShortcuts`.                                                                                                                                                                                                           |
| `/layout`                | `AppShell`, `NavigationRail`, `Sidebar` parts, `WorkspacePage`, `WorkspacePagePlaceholder`, `RecordPage.View`, `WorkbenchPage`, `Workbench`, `WorkbenchScroll`, `WorkbenchFooter`, `FocusPage`, `ReadingColumn`, and `DevToolsBar`.                                            |
| `/collections`           | `CollectionPage`, `CollectionSection`, `DataTable`, `DataTablePlaceholder`, `tableColumns`, `DataTableText`, `CardColumns`, `Details`, `DetailsPlaceholder`, `MetricGrid`, `Metric`, `Timestamp`, and `Timeline`.                                                              |
| `/content`               | `JsonViewer`, `LogViewer`, `MediaViewer`, `MediaViewerPlaceholder`, `PlaybackBar`, `StackTrace`, `TextMatch`, `TimelineScrubber`, `Trace`, and `ViewportFrame`.                                                                                                                |
| `/content/link`          | Safe content links without a renderer dependency.                                                                                                                                                                                                                              |
| `/content/markdown`      | Completed and streaming Markdown, embedded headings, and inert previews.                                                                                                                                                                                                       |
| `/content/code`          | Source-preserving code highlighting.                                                                                                                                                                                                                                           |
| `/content/diff`          | File changes and patches.                                                                                                                                                                                                                                                      |
| `/content/tree`          | File paths, statuses, and controlled selection.                                                                                                                                                                                                                                |
| `/ai`                    | `Conversation`, `ConversationPlaceholder`, `Message`, `MessageAction`, `MessageReactions`, `MessageBoundary`, `PromptInput`, `PromptInputPlaceholder`, `ReplyIndicator`, `CommandActivity`, `CommandDetails`, `Approval`, `Sources`, and `InlineCitation`.                     |
| `/charts`                | `ChartGrid`, `ChartPlaceholder`, `ChartFrame`, `ChartLink`, `ToneScope`, legends, formats, and shared figure props.                                                                                                                                                            |
| `/charts/cartesian`      | Lines, ranges, areas, sparklines, small multiples, bars, bridges, and scatter plots.                                                                                                                                                                                           |
| `/charts/distribution`   | Histograms, cumulative distributions, intervals, ranked values, box, violin, strip, and ridgeline plots.                                                                                                                                                                       |
| `/charts/matrix`         | Matrices and their confusion, correlation, attention, and calendar presets, token heatmaps, and color legends.                                                                                                                                                                 |
| `/charts/graph`          | Supplied relationships, weighted flows, attribution graphs, and tree diagrams.                                                                                                                                                                                                 |
| `/charts/hierarchy`      | Treemaps and icicles.                                                                                                                                                                                                                                                          |
| `/charts/timeline`       | Trace timelines, waterfall intervals and instants, and lanes of events.                                                                                                                                                                                                        |
| `/charts/trend`          | Curves over a step or layer, many runs, slopes, rank changes, and horizon rows.                                                                                                                                                                                                |
| `/charts/comparison`     | Dot plots, dumbbells, and bullet bars.                                                                                                                                                                                                                                         |
| `/charts/relationship`   | Contours, scatter matrices, parallel coordinates, embedding maps, and density maps.                                                                                                                                                                                            |
| `/charts/text`           | Token examples, next-token predictions, layer by position token grids, and token links.                                                                                                                                                                                        |
| `/charts/image`          | Image grids, attribution overlays, and image atlases.                                                                                                                                                                                                                          |
| `/charts/cells`          | Bar, heat, change, interval, and spark graphics for table cells.                                                                                                                                                                                                               |
| `/charts/transforms`     | Bins, densities, fits, quantiles, ranks, smoothing, and sampling that an application calls before drawing.                                                                                                                                                                     |
| `/charts/plot`           | The plot kernel: scales, ticks, axes, marks, and states for a chart the library lacks.                                                                                                                                                                                         |
| `/charts/figure`         | Figure specs as JSON: validate a spec, draw it, describe it, and read the chart guide.                                                                                                                                                                                         |
| `/lesson`                | Lessons: named values with ranges, controls in prose, players, one shared clock, and tweens.                                                                                                                                                                                   |
| `/lesson/spec`           | Lesson plans and defined lessons as data: checks, outlines, teaching advice, and the explainer guide.                                                                                                                                                                          |
| `/lesson/agent`          | Tutor tools, a learner trace, and guided tours over the agent bridge.                                                                                                                                                                                                          |
| `/scene`                 | Diagrams whose objects keep their identity: nodes, wires, plane marks, cards, cells, tokens, and flows.                                                                                                                                                                        |
| `/article`               | Explorable essays: beats, figures, predictions, challenges, notes, and four views of one essay.                                                                                                                                                                                |
| `/mdx`                   | An essay written as one MDX file, with every teaching part available without imports.                                                                                                                                                                                          |
| `/kits/training`         | A run dashboard, a run table, and a sweep overview.                                                                                                                                                                                                                            |
| `/kits/operations`       | Service health, budgets against objectives, and an incident timeline.                                                                                                                                                                                                          |
| `/kits/evaluation`       | A model leaderboard, a score breakdown, and a two-model comparison.                                                                                                                                                                                                            |
| `/kits/interpretability` | Feature cards and lists, an attribution workbench, attention heads, a logit lens, a feature map, and steering.                                                                                                                                                                 |
| `/kits/research`         | Recorded motion replays, named moments, stills, and specimen diffs.                                                                                                                                                                                                            |
| `/theme`                 | `ThemeProvider`, `useTheme`, `applyDocumentTheme`, and low-level `themeProps`.                                                                                                                                                                                                 |
| `/agent`                 | Optional UI SDK bridge for a host that enables component inspection and actions.                                                                                                                                                                                               |
| `/csp`                   | Application-supplied content security policy configuration (`CSPProvider`).                                                                                                                                                                                                    |
| `/tokens`                | Compiled token references for runtime styles.                                                                                                                                                                                                                                  |
| `/tokens.stylex`         | Variable definitions for StyleX authoring and themes.                                                                                                                                                                                                                          |
| `/constants.stylex`      | Compile-time conditions, palette values, layers, and shared geometry.                                                                                                                                                                                                          |
| `/styles.css`            | Component styles and token defaults.                                                                                                                                                                                                                                           |
| `/unsafe`                | Demoted low-level and compound escape hatches (`UnsafePageLayout`, `UnsafePanel`, `UnsafeAsyncRegion`, `UnsafeRecordPage`, etc., each requiring a concrete `reason`).                                                                                                          |
| `/verify`                | Automated DOM geometry and revisit verifiers: `verifyMechaneDocument`, `verifyMechanePage`, `verifyNavigationNoFlash`, `assertNoNavigationFlash`, and `formatVerifyReport`.                                                                                                    |

Focused entries keep renderer and chart dependencies out of basic controls. There is no all-components barrel. Renderers
initialize when used, without a consumer-managed worker pool or grammar CDN. The
[content guide](https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/ui-content.md) explains assets,
input limits, and readable fallbacks.

## The 5 page archetypes & layout grammar

Elements `0.100.0` composes every route inside `AppShell` from **five closed page archetypes** so spacing, bleed, sticky
headers, and keyboard focus are owned by the library rather than ad-hoc wrappers. Never nest page archetypes inside each
other, and never wrap tables, metrics, or charts in bordered cards.

| Archetype                     | Entry          | Use it for                                                                                                                                                                                                  |
| ----------------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `CollectionPage`              | `/collections` | Full-width searchable/filterable entity list whose title header owns search, filters, `freshness`, bounded `actions`, and `selectionActions`.                                                               |
| `RecordPage.View`             | `/layout`      | Full-page record detail with top breadcrumb toolbar (`backLabel / title`, `meta`, `status`, `freshness`, bounded `actions`), built-in `read`, optional `aside`, and `single`, `tabs`, or `route-tabs` body. |
| `WorkspacePage`               | `/layout`      | Overview, analytics, or multi-view workspace capped at 1–2 blocks (`single`, `summary-and-surface`, `tabs`, or `route-tabs`), with `breadcrumbs`, `scopeControl`, `freshness`, and bounded `actions`.       |
| `WorkbenchPage` / `Workbench` | `/layout`      | Full-height split-pane view strictly for simultaneous-context workflows (for example scrubbing a trace timeline beside its `Details` inspector).                                                            |
| `FocusPage`                   | `/layout`      | Centered single-column task page (`maxWidth: 360px`) for sign-in, onboarding, or standalone confirmation.                                                                                                   |

### Unified sticky top full-width tabs

Both `WorkspacePage` and `RecordPage.View` share the exact same full-width sticky top tab bar (`kind: 'tabs'` for local
or linked tabs and `kind: 'route-tabs'` for router `<Outlet />` tabs; minimum 2 tabs):

- **Zero content above tabs on `RecordPage.View`.** When `RecordPage.View` uses `tabs` or `route-tabs`, `description`,
  `metrics`, and `hero` are disallowed at the type level so tabs sit flush below the top breadcrumb toolbar. Put compact
  identity metadata (`Status`, `Badge`, `CopyValue`, `Timestamp`) in `meta`, and place overview metrics or media inside
  the first tab.
- **Per-tab bleed (`inset` | `full` | `reading`).** Each surface or tab declares its bleed mode: `full` spans
  edge-to-edge for collections and tables, `inset` applies standard page padding for charts and grids, and `reading`
  constrains prose and forms to a `ReadingColumn`.
- **Automatic collection control hoisting.** When a `CollectionSection` renders inside a tabbed `WorkspacePage` or
  `RecordPage.View`, it automatically portals its Find, Filters, and action controls into the top tab-bar actions slot
  and omits a duplicate sub-header (pass `showHeader` only when an explicit section title is needed).

### Bounded typed actions & zero manual Refresh buttons

Page headers on `WorkspacePage`, `RecordPage.View`, `CollectionPage`, `CollectionSection`, and `WorkbenchPage` accept a
single `action` or a bounded 1–3 tuple `actions` of typed `PageAction` items (`create`, `navigate`, `export`, `copy`,
`menu`, `action`, or `destructive`).

- **No manual Refresh buttons.** `PageAction` rejects `Refresh`, `Reload`, and `Refetch` labels at compile time
  (`NonRefreshLabel`) and runtime. Live reads refresh quietly in the background; surface subscription health with
  `Freshness` (`freshness` prop: `live | syncing | reconnecting | stale(onRetry) | offline(onRetry)`), which exposes
  `Retry` only when `stale` or `offline`.
- **Built-in destructive confirmation.** `PageAction` `kind: 'destructive'` opens a `ConfirmDialog` automatically (with
  optional `requireTypedMatch`). For standalone confirmations, import `ConfirmDialog` from
  `@mechane-ai/elements/overlays` (`isOpen`, `onOpenChange`, `title`, `description`, `confirmLabel`, `tone`,
  `requireTypedMatch`, `isPending`, `error`, `onConfirm`).
- **Flat surfaces, zero card bloat.** Use `LinkCard` for destination link cards, `ActionCallout` for inline attention
  strips, `Row` for aligned inline groups, and `Stack` for vertical spacing.

### Shell & navigation

Mount one `AppShell` around the router outlet. Supply `NavigationRail` in `rail` for persistent top-level area links
(48px beside a 192px contextual sidebar; collapsing keeps the rail). Use `railFooter={{ navigation, menu }}` for
persistent links such as Settings and the account menu, `sidebarControls` for the workspace picker, and `bottomBar` for
workspace-wide controls such as `DevToolsBar` (`useDevToolsBar`). Navigation closes the phone drawer automatically; use
`NavigationItem shouldCloseOnActivate={false}` for menu triggers.

Use `SegmentedControl` from `/forms` strictly for 2–4 fixed views (never dynamic `.map` entity lists). Put global scope
pickers in `AppShell.sidebarControls`, page scope pickers in `WorkspacePage` `scopeControl`, and filterable entity lists
in `Combobox`, `SelectControl`, or `CollectionPage` filters. `Dialog.Popup` and `Popover.Popup` automatically reset
`QueryFrameContext` so tables inside overlays never attach to an enclosing collection header.

Change callbacks pass the UI SDK change details after the value (`details.reason` and `details.source`) on `Input`,
`Textarea`, collection `search` / `filters`, `FilterChips`, charts, and table `onSortChange` / `onSelectionChange`.

## Collections, clickable rows & `tableColumns`

Use `CollectionPage` for a primary list route and `CollectionSection` (`layout="fill"` inside tabs) for an embedded
collection. Both fuse search and filter controls directly into the title header (or hoist them into the parent tab bar)
and accept `ReadState<ReadonlyArray<Row>>` or `CollectionRead<Row>` in `read`. Reserve standalone `DataTable` strictly
for small static breakdowns (`query={{ mode: 'static', reason }}`).

- **Clickable-by-default `rowAction` (required).** Every `CollectionPage`, `CollectionSection`, and `DataTable` requires
  `rowAction`. Link entity rows to their full-page `RecordPage.View` route with `rowAction={{ href }}` (preserving
  middle-click, modifier-click, context menu, and single-Tab-stop arrow-key navigation), or pass
  `rowAction={{ onAction }}`. Genuinely static reference tables must opt out explicitly with
  `rowAction={{ mode: 'static', reason: '…' }}`.
- **Declarative `tableColumns.*` factories.** Prefer `tableColumns` from `/collections` so every column gets its
  semantic `role`, matching header/cell alignment, and truncation automatically:
  - `primary` / `text` — start-aligned single-line identity and text with optional short `secondary` subtext (keep
    `secondary` compact metadata or units — never multi-word prose sentences) and `shouldTruncate`.
  - `status` / `badge` — semantic `<Status>` dot (`variant: 'status' | 'badge'`) or `<Badge>` pill.
  - `identifier` / `copyId` — monospace identifiers and copyable IDs with optional per-row `copyLabel`.
  - `number` — right-aligned tabular numerals with `format` (`Intl.NumberFormatOptions` or formatter) and optional short
    `secondary` line.
  - `timestamp` — right-aligned timestamps with `format: 'short' | 'relative'` and `tooltip`.
  - `link` — inline `TextLink` cell (`isExternal` supported).
  - `unsafeCell` — explicit escape hatch requiring a non-empty `reason`.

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
  query={{
    mode: 'local',
    search: (run) => `${run.name} ${run.model}`,
    filters: [{ id: 'status', label: 'Status', value: (run) => run.status }],
  }}
  rowAction={{ href: (run) => `/runs/${run.id}` }}
/>;
```

Rows are 48px high by default and truncate text cleanly; pass `rowSizing="content"` for intentional multiline records.
Use `DataTableText` when composing a custom primary + secondary string cell. `CardColumns` renders state-grouped cards
with `onMoveCard` (no drag-and-drop), `Timeline` renders keyboard-navigable event streams, `Details` renders key/value
record metadata (with `DetailsPlaceholder` while pending), and `MetricGrid` / `Metric` summarize key figures with
`isLoading` geometry reservation.

## Content viewers, AI & theming

### Structured content (`@mechane-ai/elements/content`)

- **`JsonViewer`**: Inspectable JSON tree with `defaultExpandedDepth`, `maxDepth`, `maxEntries`, `maxHeight`,
  `variant="default" | "embedded"`, and `allowRawToggle` + `defaultView="tree" | "code"` so readers can switch cleanly
  between interactive tree inspection and copyable raw JSON.
- **`ViewportFrame`**: Contained media, canvas, or embedded replay stage with
  `aspectRatio="16/9" | "16/10" | "4/3" | "fill"`, `headerStart`, `headerEnd`, optional `notice`, and
  `state="pending" | "ready" | "failed"` overlay `placeholder`.
- **`Trace`, `LogViewer`, `StackTrace`, `MediaViewer`, `PlaybackBar`, `TimelineScrubber`, `TextMatch`**, plus focused
  `/content/markdown`, `/content/code`, `/content/diff`, and `/content/tree` entries.

### Conversations & AI (`@mechane-ai/elements/ai`)

Compose transcripts with `Conversation` (`ConversationPlaceholder` while pending), `Message` (`MessageAction`,
`MessageReactions`, `MessageBoundary`), `PromptInput` (`PromptInputPlaceholder`), `ReplyIndicator`, `CommandActivity` /
`CommandDetails`, `Approval`, `Sources`, and `InlineCitation`.

### Themes, tokens, CSP & notifications

Wrap your app in `ThemeProvider` from `@mechane-ai/elements/theme` to persist `'system' | 'light' | 'dark'` preference
and apply `themeProps` onto `document.documentElement` automatically so portaled menus, dialogs, and tooltips inherit
the active theme. Read or change the preference anywhere with `useTheme()`, or apply themes manually in SSR shells with
`applyDocumentTheme` / `themeProps`.

```tsx
import { SegmentedControl } from '@mechane-ai/elements/forms';
import { ThemeProvider, useTheme } from '@mechane-ai/elements/theme';

function ThemeToggle() {
  const { preference, setPreference } = useTheme();
  return (
    <SegmentedControl.Root value={preference} onValueChange={setPreference} aria-label="Theme">
      <SegmentedControl.Item value="system">System</SegmentedControl.Item>
      <SegmentedControl.Item value="light">Light</SegmentedControl.Item>
      <SegmentedControl.Item value="dark">Dark</SegmentedControl.Item>
    </SegmentedControl.Root>
  );
}
```

For custom StyleX styles and themes, import variables from `@mechane-ai/elements/tokens.stylex` and compile-time
constants from `@mechane-ai/elements/constants.stylex`. The ordinary `/tokens` entry supplies compiled runtime token
references for StyleX or CSS custom properties.

With Vite and StyleX 0.19.1, configure the consumer as follows:

```ts
import stylex from '@stylexjs/unplugin/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    stylex({
      useCSSLayers: true,
      debug: false,
      runtimeInjection: false,
      unstable_moduleResolution: { type: 'commonJS' },
      externalPackages: ['@mechane-ai/elements'],
    }),
  ],
  resolve: { alias: [{ find: /^@mechane-ai\/elements\/tokens\.stylex$/, replacement: '@mechane-ai/elements/tokens' }] },
});
```

When an application's Content Security Policy requires nonces, wrap its component tree in `CSPProvider` from
`@mechane-ai/elements/csp` with the request nonce and preserve it through hydration.

Mount one `Toaster` from `/feedback` and call `toast` (`toast.error({ title: 'Could not save' })`) for consequential
action outcomes or retained-content refresh failures. Keep initial-read failures and field validation inline.

## Async reads, caching & zero-CLS loading

Use `ReadView` with `ReadState<T>` from `@mechane-ai/elements/feedback` (or pass `read` directly to `RecordPage.View`,
`CollectionPage`, or `CollectionSection`). Combine or derive reads with `mapReadState` and `combineReadStates`.

- **Delayed reveal & zero CLS.** Pending reserves destination geometry immediately (`WorkspacePagePlaceholder`,
  `DataTablePlaceholder`, `DetailsPlaceholder`, `ConversationPlaceholder`, `PromptInputPlaceholder`, `FieldPlaceholder`,
  `ChartPlaceholder`, `MediaViewerPlaceholder`, `Metric isLoading`) and reveals decorative placeholders only after the
  shared 2-second delay. Ready-at-mount and failed reads appear immediately; reduced motion disables fades.
- **Quiet refresh & inline failure recovery.** Background refreshes keep authorized content, focus, and drafts mounted.
  Failed initial reads render an inline `EmptyState` with `Retry`; failed refreshes over retained content render a
  non-blocking stale-data banner with `Retry`.
- **Persistent client cache (zero back-navigation flash).** Back page reads with `@tanstack/db` or
  `@tanstack/query-core` / `@tanstack/react-query` instead of ephemeral `useState` + `useEffect` fetches so revisiting a
  route renders cached data on the first frame with zero skeleton flash. Wrap routes in `LoadingScope` with the route
  `identity` so cold dependent reads share one clock.

## Verification & static guardrails

Elements ships two automated enforcement layers for CI and local development:

1. **Static AST check (`mechane-elements-check`)** — powered by `oxc-parser`, checking 16 rules including
   `no-refresh-button`, `max-blocks-per-view`, `no-detached-table-query`, `no-panel-card-bloat`,
   `no-prose-in-table-secondary`, `no-ephemeral-page-fetch`, `no-unsafe-import`, `no-unsafe-without-reason`,
   `no-inline-style`, `no-adhoc-layout-classname`, `no-raw-html-controls`, `no-segmented-control-overcrowded`,
   `no-dual-controlled-props`, `no-nested-page-archetypes`, and `no-ui-sdk-alongside-elements`:

   ```sh
   pnpm exec mechane-elements-check src
   pnpm exec mechane-elements-check --max-unsafe=3 src   # ratchet /unsafe imports downward during migration
   ```

2. **DOM geometry & zero-flash verification (`@mechane-ai/elements/verify`)**:
   - `verifyMechaneDocument(root?, options?)` — synchronous Vitest/JSDOM check covering full-bleed alignment,
     `table-in-inset-bleed`, `chart-in-full-bleed`, `tab-bar-not-top-level`, `flush-tab-to-full-bleed-gap`,
     `cell-alignment-mismatch`, `table-secondary-too-long`, `too-many-blocks`, `too-many-toolbar-actions`,
     `refresh-button-in-toolbar`, `nested-page-archetype`, `panel-wrapping-data-surface`, and
     `segmented-control-overcrowded`.
   - `verifyMechanePage(page, options?)` + `formatVerifyReport(report)` — Playwright browser geometry verification.
   - `verifyNavigationNoFlash(root?)` / `assertNoNavigationFlash(root?)` — asserts that revisiting a previously loaded
     route renders zero `[aria-busy="true"]` or placeholder/skeleton nodes on the first frame.

## Charts and figures

Every chart is built from one plot kernel and takes the same figure props. This is the idea:

- **One kernel.** Scales, ticks, axes, marks, readout and keyboard cursor come from `/charts/plot`, so charts behave
  alike. A chart owns its input and the arrangement of parts.
- **Shared figure props.** Each chart takes `title`, `description`, `locale`, `source`, `coverage`, `transforms`,
  `status` and `emptyLabel`. Selection is `selected` with `onSelectedChange`. `Waterfall` takes a subset of these.
  `Sparkline`, `ColorLegend` and the table cells are compact graphics and do not take them.
- **Declared formats and locale.** A number is written from `Intl` options and the figure's required `locale`. There is
  no formatter-function prop. Axes are `{ label, domain?, scale?, format, tickFormat? }`, and heights are `'compact'`,
  `'regular'` or `'tall'`.
- **One meaning per visual channel.** Hue names a thing, lightness is a magnitude, two hues around a middle are a signed
  value, a dashed stroke is modelled, a pale band is uncertainty, a hollow mark is missing and gray is context.
- **States.** Each figure has loading, empty, invalid and partial states. A figure that draws part of its data says how
  much beside its title. The footnote names the source and each transform.

Statistics stay outside charts. Compute bins, quantiles, densities and fits with `/charts/transforms` and name them in
`transforms`.

### Choose a chart

The table is the library's own `chartGuide`: one entry per registered chart, grouped by family, with the question the
chart answers. Each family is the import entry `@mechane-ai/elements/charts/<family>`. The
[chart guide](https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/ui-charts.md#choose-a-chart) adds
when to use each chart and when another is better. Use a table when exact comparison matters more than shape.

| Family entry           | Chart                 | The reader asks                                                           |
| ---------------------- | --------------------- | ------------------------------------------------------------------------- |
| `/charts/trend`        | `CurveChart`          | How did a metric change over training steps or another ordered variable?  |
| `/charts/trend`        | `RunsChart`           | How does one run compare with the whole sweep it belongs to?              |
| `/charts/trend`        | `SlopeChart`          | How did each item move between two to six conditions?                     |
| `/charts/trend`        | `BumpChart`           | How did the ranking of items change across stages?                        |
| `/charts/trend`        | `HorizonChart`        | Which of many series run above or below normal, and when?                 |
| `/charts/comparison`   | `DotPlot`             | How do a few models compare on each of several measures?                  |
| `/charts/comparison`   | `DumbbellPlot`        | How much did each row change between two measurements?                    |
| `/charts/comparison`   | `BulletBar`           | Is each measure meeting its target?                                       |
| `/charts/cartesian`    | `BarChart`            | How large is each amount, by category and series?                         |
| `/charts/cartesian`    | `BridgeChart`         | Which changes add up to the difference between two totals?                |
| `/charts/cartesian`    | `BreakdownBar`        | How does one total split into parts?                                      |
| `/charts/cartesian`    | `ScatterPlot`         | How do two measures of the same records relate?                           |
| `/charts/cartesian`    | `LineChart`           | How did a measure change over time?                                       |
| `/charts/cartesian`    | `AreaChart`           | How did a total and its parts change over time?                           |
| `/charts/cartesian`    | `SmallMultiples`      | How do several related measures move together over the same time?         |
| `/charts/cartesian`    | `Sparkline`           | Which way is one measure trending, at a glance?                           |
| `/charts/distribution` | `Histogram`           | How are the values of one measure distributed?                            |
| `/charts/distribution` | `ECDF`                | What share of values falls below a given level?                           |
| `/charts/distribution` | `IntervalPlot`        | What is each estimate, and how uncertain is it?                           |
| `/charts/distribution` | `RankedBars`          | Which items rank highest on one measure?                                  |
| `/charts/distribution` | `BoxPlot`             | How do the distributions of several groups compare?                       |
| `/charts/distribution` | `ViolinPlot`          | How does the shape of a distribution differ between groups?               |
| `/charts/distribution` | `StripPlot`           | Where does every single value of each group fall?                         |
| `/charts/distribution` | `Ridgeline`           | How does a distribution shift across many ordered groups?                 |
| `/charts/matrix`       | `Matrix`              | What is the value for every pair of two categories?                       |
| `/charts/matrix`       | `TokenHeatmap`        | Which tokens of a text carry the most of a score?                         |
| `/charts/matrix`       | `ConfusionMatrix`     | Which classes does a classifier confuse with which?                       |
| `/charts/matrix`       | `CorrelationMatrix`   | Which measures move together?                                             |
| `/charts/matrix`       | `AttentionMatrix`     | Which earlier tokens does each token attend to?                           |
| `/charts/matrix`       | `CalendarHeatmap`     | How does a daily measure vary by week and weekday?                        |
| `/charts/graph`        | `RelationGraph`       | How are a few named things connected?                                     |
| `/charts/graph`        | `FlowDiagram`         | Where does a quantity go between stages?                                  |
| `/charts/graph`        | `AttributionGraph`    | Which features carry a model’s answer from the prompt to the output?      |
| `/charts/graph`        | `TreeDiagram`         | How is a hierarchy structured?                                            |
| `/charts/hierarchy`    | `Treemap`             | Which parts make up most of a total?                                      |
| `/charts/hierarchy`    | `Icicle`              | How does a total split through nested levels?                             |
| `/charts/timeline`     | `TraceTimeline`       | How long did concurrent spans take across lanes, with zoom and highlight? |
| `/charts/timeline`     | `Waterfall`           | When did each step of a request or run start and end?                     |
| `/charts/timeline`     | `StreamTimeline`      | Which streams have activity in this window, and where is the source?      |
| `/charts/timeline`     | `EventStrip`          | What happened when, across a few kinds of events?                         |
| `/charts/relationship` | `ContourPlot`         | What does a value look like over two continuous inputs?                   |
| `/charts/relationship` | `ScatterMatrix`       | How do several measures relate to each other, pair by pair?               |
| `/charts/relationship` | `ParallelCoordinates` | Which records do well on many measures at once?                           |
| `/charts/relationship` | `EmbeddingMap`        | How do many items cluster in a learned embedding space?                   |
| `/charts/relationship` | `DensityMap`          | Where are points concentrated over two measures?                          |
| `/charts/text`         | `TokenExamples`       | On which passages, and which tokens, does a feature fire?                 |
| `/charts/text`         | `TokenPredictions`    | Which tokens does the model expect next, and how did that change?         |
| `/charts/text`         | `TokenGrid`           | How does a per-token value change across layers or conditions?            |
| `/charts/text`         | `TokenLinks`          | Which tokens most influence which later tokens?                           |
| `/charts/image`        | `ImageGrid`           | What do a set of images look like, with a value for each?                 |
| `/charts/image`        | `AttributionOverlay`  | Which parts of an image drove the model’s output?                         |
| `/charts/image`        | `ImageAtlas`          | How do images arrange over a two-dimensional layout?                      |

`ColorLegend`, the table cells in `/charts/cells`, the placeholders and the kits are not registered charts, so the guide
does not list them. `chartGuide` is exported from `@mechane-ai/elements/charts/figure`, so an application or an agent
can read the same guidance at run time. Each entry has `chart`, `family`, `question`, `use`, `avoid` and `example`, a
small valid figure spec.

```ts
import { chartGuide } from '@mechane-ai/elements/charts/figure';

const entry = chartGuide.find((item) => item.chart === 'Histogram');
// entry?.question, entry?.use, entry?.avoid, entry?.example
```

### Link figures and keep one hue per thing

Give a thing one id in every figure. `ToneScope` gives each id one hue. `ChartLink` shares one inspected id between the
figures inside it: pointing at a record in one figure marks the record with the same id in the others. `ChartGrid` is a
`ChartLink` and a `ToneScope` laid out as panels with one title.

```tsx
import { ChartLink, ToneScope } from '@mechane-ai/elements/charts';
import { DotPlot } from '@mechane-ai/elements/charts/comparison';
import { CurveChart } from '@mechane-ai/elements/charts/trend';

export function Runs() {
  return (
    <ToneScope ids={['base', 'wide']}>
      <ChartLink>
        <CurveChart
          title="Validation loss"
          locale="en-US"
          series={[
            {
              id: 'base',
              label: 'Base',
              points: [
                { x: 100, y: 4.2 },
                { x: 1000, y: 2.6 },
              ],
            },
            {
              id: 'wide',
              label: 'Wide',
              points: [
                { x: 100, y: 4.1 },
                { x: 1000, y: 2.2 },
              ],
            },
          ]}
          x={{ label: 'Training step', scale: 'log', format: { maximumFractionDigits: 0 } }}
          y={{ label: 'Loss (nats)', format: { maximumFractionDigits: 2 } }}
        />
        <DotPlot
          title="Score by task"
          locale="en-US"
          rows={[{ id: 'code', label: 'Code' }]}
          series={[
            { id: 'base', label: 'Base', values: { code: 0.61 } },
            { id: 'wide', label: 'Wide', values: { code: 0.68 } },
          ]}
          value={{ label: 'Accuracy', domain: [0, 1], format: { style: 'percent' } }}
        />
      </ChartLink>
    </ToneScope>
  );
}
```

A figure that draws series can also take emphasis from outside, which never changes selection:

- `CurveChart`, `DotPlot` and `BarChart` take `highlighted`, the id of the one series drawn at full strength while the
  others fade, or `null` for none. Left out on `CurveChart` and `DotPlot`, it follows the enclosing `ChartLink`, so
  hovering a table row that inspects a series id lights that series. `RunsChart` takes `featured`, a required list of
  the run ids drawn in their hue, and no `highlighted`.
- `CurveChart` takes `labels`: `'legend'` (the default) names the series in a legend, `'inline'` writes each name at the
  end of its line when there is room, and `'none'` leaves them out when a legend beside a grid already names them.
- `useScopedTone(id)` returns the hue the enclosing `ToneScope` gives an id, or `undefined` outside a scope. Use it so a
  word or a diagram part matches its chart.
- `useChartLinkControl()` returns `{ inspected, inspect }` for the enclosing `ChartLink`, or `undefined` outside one.
  Call `inspect(id, { reason, event })` from prose or a diagram to point every linked figure at a record.

### Describe a figure as JSON

A figure spec is `{ chart, props }` as plain JSON. `chart` is the name of a registered chart, and `props` are its props
without callbacks and React content, such as `actions`. An agent or a server writes it. The entry
`@mechane-ai/elements/charts/figure` exports:

| Export                  | What it does                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- |
| `FigureSpec`            | The type of a spec. `FigureSpecOf<'Histogram'>` is the spec of one chart.                                   |
| `validateFigureSpec(x)` | Returns `{ kind: 'ok', spec }` or `{ kind: 'invalid', message }`. It checks the structure and never throws. |
| `Figure`                | Draws a spec. It takes `selected`, `onSelectedChange` and `status` beside it.                               |
| `describeFigure(spec)`  | Returns the figure as one short text for a place that cannot draw it.                                       |
| `figureCharts`          | `{ chart, family }` for every registered chart.                                                             |
| `chartGuide`            | The guide above, as data.                                                                                   |

`validateFigureSpec` checks that the input is an object, that `chart` is registered, that `props` is an object holding
every required prop with the right JSON kind, that no function is inside, and that `locale` is not empty. Each chart
then checks its own values. `Figure` runs the same check. For a bad spec it draws the shared invalid figure with the
reason in place of the chart, so a spec an agent got wrong is visible and nothing throws. `selected` and
`onSelectedChange` reach only the charts that take a selection, and `status` replaces the spec's own while newer data
loads.

```tsx
import { Figure, describeFigure, validateFigureSpec } from '@mechane-ai/elements/charts/figure';

const spec = {
  chart: 'Histogram',
  props: {
    title: 'Request latency',
    description: 'Synthetic requests over one hour, in 25 ms bins.',
    locale: 'en-US',
    source: 'Synthetic trace',
    transforms: ['Binned at 25 ms'],
    value: { label: 'Latency (ms)', format: { maximumFractionDigits: 0 } },
    count: { label: 'Requests', format: { maximumFractionDigits: 0 } },
    bins: [
      { id: 'b0', label: '0 to 25 ms', lowerBound: 0, upperBound: 25, count: 120 },
      { id: 'b1', label: '25 to 50 ms', lowerBound: 25, upperBound: 50, count: 340 },
    ],
  },
};

const result = validateFigureSpec(spec);

export function Latency() {
  return result.kind === 'ok' ? <Figure spec={result.spec} /> : null;
}

// For this spec, describeFigure(result.spec) returns:
// A histogram, "Request latency", with 2 bins. Synthetic requests over one hour, in 25 ms bins. Source: Synthetic trace. Transforms: Binned at 25 ms.
```

`describeFigure` names the chart and its title, then the description, how much of the data is drawn when `coverage` is
set, the source, the transforms, and how many records the spec holds. It does not restate the values.

A misspelt chart name is refused with the close names:

```ts
validateFigureSpec({ chart: 'Histogramm', props: { title: 'Request latency', locale: 'en-US' } });
// { kind: 'invalid', message: '"Histogramm" is not a registered chart. Did you mean Histogram?' }

validateFigureSpec({ chart: 'Bar', props: {} });
// { kind: 'invalid', message: '"Bar" is not a registered chart. Did you mean BarChart, BreakdownBar, RankedBars?' }
```

The `use-elements` skill's [figures guide](skills/use-elements/references/figures.md) has the rules for an agent that
writes specs.

### Build a chart the library lacks

`@mechane-ai/elements/charts/plot` is the kernel every chart uses. It exports the scales, ticks and paths, the plot
layout, `PlotSurface`, `PlotAxes` and `PlotClip`, the marks (`LineMark`, `AreaMark`, `BandMark`, `DotMark`, `BarMark`,
`RuleMark`, `IntervalMark`, `LabelMark`, `SymbolMark`, `RingMark`, `LinkMark`, `ConnectorMark` and `GuideMark`), the
`Chart` primitive with `ChartCursor`, `ChartInspection` and `ChartData`, the frame and its states (`FigureFrame`,
`FigureLoading`, `FigureEmpty`, `FigureInvalid`), `useTones`, the tick helpers (`axisTicks`, `timeAxisTicks`,
`tickTexts`, `ticksMinimum`), the label placement helpers (`freeLabelSpot`, `labelBox`), and the canvas and WebGL
layers. `FigureFrame` takes `seriesLegend`, a legend that names things, above the plot, and `scaleLegend`, a color or
size scale, below it. A custom chart that is built from these has the same axes, readout, keyboard cursor, states and
tones as the others. Take `FigureProps`, `formatValue` and `useLinkedInspection` from `/charts`. Do not draw your own
scale or axis.

### Kits

A kit composes charts into a page for one domain: `/kits/training` for runs, `/kits/evaluation` for model comparison,
`/kits/operations` for service health, `/kits/interpretability` for features, attribution, attention and steering. A kit
adds no marks. It decides which figures answer the question and shares one tone scope and one linked inspection between
them. The application supplies every value. The `use-elements` skill's
[kits guide](skills/use-elements/references/kits.md) lists each component and the data it takes.

### Renderer limits

Marks a reader inspects one by one draw as SVG. Most charts export a limits object, such as `scatterLimits`, and refuse
input above it with a message that names the limit. `BarChart`, `BridgeChart`, `BreakdownBar` and `Treemap` share
`categoricalLimits`, exported from `/charts`. `Histogram`, `ECDF`, `IntervalPlot` and `RankedBars` share
`distributionLimits`, exported from `/charts/distribution`. `EmbeddingMap` draws on canvas up to 100,000 points and with
WebGL up to 1,000,000, and `DensityMap` draws its grid on canvas. A canvas or WebGL plot keeps the same inspection,
selection, readout and text alternative as an SVG plot. The WebGL figure was measured in a headless software renderer,
not on a GPU.

## Explorable explanations

A lesson is a set of named values a reader can change, such as a batch size or a temperature, and everything that reads
them: the sentences, the controls, the figures and an agent. Six entries build an essay in layers. `/lesson` holds the
values, `/scene` draws diagrams, `/article` arranges beats of prose and figures, and `/mdx` lets one file hold the
essay. `/lesson/spec` checks a plan before any component exists, and `/lesson/agent` lets a tutor model read and move
the lesson. The idea:

- **One store.** `defineLesson` declares each param with its range, step and format, each derived value as a pure
  function of the values before it, and each beat with its states as plain data. `Lesson` holds the values in one UI SDK
  primitive. A number in a sentence, a slider, a figure, a player and an agent read and set the same names. A value
  outside a param's range is refused with an error that names the param and its bounds.
- **States, not animations.** You say where things are. A `Scene` object given new props eases to them, a wire follows
  its ends, and an object with the same `id` is the same thing in every state. Every move runs on one shared clock
  (`createTween` and `useTween`), and a reader who asked for reduced motion gets the end state at once.
- **One kernel.** A `Scene` draws with the plot kernel, so a diagram has the chart's tones, readout and keyboard cursor.
  Every labelled object is an item the arrow keys reach, and with the scene's `onSelectedChange` a press or Enter acts
  on it, such as turning a card.
- **Four views of one essay.** An `Article` renders the same children as a scrolling essay, a presentation, a static
  page or a beat sheet. The views differ in arrangement only.
- **Only the reader's acts count.** Predictions, challenges and hints change the reader's progress only when the reader
  makes them. A change an agent makes never commits a prediction or reaches a challenge.
- **Agents use the bridge.** The lesson and the reader's progress appear in the UI SDK agent snapshot. Tutor tools, the
  learner trace and tours read and act through `createAgent` and nothing else.

Define a lesson, then put its values in a sentence and a diagram. `Param` is a number the reader drags in place, and
`Value` writes a value in its declared format:

```tsx
import { defineLesson, Lesson, Param, ParamSlider, useLesson, Value } from '@mechane-ai/elements/lesson';
import { Scene, SceneNode, SceneWire } from '@mechane-ai/elements/scene';

const lesson = defineLesson({
  id: 'batch-noise',
  title: 'Why a bigger batch is quieter',
  params: {
    batch: {
      kind: 'number',
      label: 'Batch size',
      value: 4,
      min: 1,
      max: 256,
      step: 1,
      scale: 'log',
      format: { maximumFractionDigits: 0 },
    },
  },
  derived: {
    noise: {
      label: 'Gradient noise',
      format: { style: 'percent', maximumFractionDigits: 0 },
      from: ({ batch }) => 1 / Math.sqrt(batch),
    },
  },
  beats: [
    {
      id: 'noise',
      title: 'Noise falls with the square root',
      goal: 'Find that four times the examples halves the noise.',
      states: [
        { id: 'four', label: 'Four examples', values: { batch: 4 } },
        { id: 'sixty-four', label: 'Sixty-four examples', values: { batch: 64 } },
      ],
    },
  ],
});

function BatchScene() {
  const { values } = useLesson(lesson);

  return (
    <Scene title="From a batch to a gradient" x={[0, 2]} y={[0, 1]} height="compact">
      <SceneNode id="batch" at={[0.5, 0.5]} text={`${values.batch} examples`} />
      <SceneNode
        id="gradient"
        at={[1.5, 0.5]}
        shape="pill"
        text="gradient"
        label={`The averaged gradient, ${Math.round(values.noise * 100)}% as noisy as one example`}
        tone={values.noise > 0.5 ? 'negative' : 'positive'}
      />
      <SceneWire from="batch" to="gradient" label="The examples are averaged" />
    </Scene>
  );
}

export function BatchPage() {
  return (
    <Lesson lesson={lesson} locale="en-US" shouldSyncUrl>
      <p>
        A gradient from <Param name="batch" /> examples is <Value name="noise" /> as noisy as one example.
      </p>
      <BatchScene />
      <ParamSlider name="batch" />
    </Lesson>
  );
}
```

A state is the whole picture. `showState` (and `show` from `useLesson`) sets every param the state does not name back to
the lesson's opening value, so a state looks the same live, on the beat sheet and in a tour. `setMany` changes some
params and keeps the rest. `show` and `reset` act on the whole lesson: a figure's Reset button that calls `reset` clears
what the reader did in every other beat. Call `resetBeat(beat)` instead. It returns only the params that beat owns to
their opening values, in one change with the reason `reset`. A beat owns the params its `params` lists, or else those
its states set.

`useLesson(lesson)` types the values from the definition, so `values.noise` is a number and `set('batch', 'high')` does
not compile. `shouldSyncUrl` keeps the values in the address bar, and `storageKey` keeps them across visits. A `Scene`
without a `locale` takes the locale of the `Lesson` around it.

An `Article` renders the `Lesson` for you and arranges its children as beats. A `Beat` takes the id of a beat the lesson
declares, so its title, tutor notes, reveal steps and states stay in the definition. `Figure` numbers a figure, gives it
a caption and a text description, and `Predict` asks the reader to commit a guess before the answer shows:

```tsx
import { Article, Beat, Figure, Predict } from '@mechane-ai/elements/article';

export function BatchEssay() {
  return (
    <Article
      lesson={lesson}
      locale="en-US"
      title="Why a bigger batch is quieter"
      summary="The gradient of a batch is an average. See how its noise falls as the batch grows."
      storageKey="batch-noise"
    >
      <Beat id="noise">
        <p>
          With <Param name="batch" /> examples, the gradient is <Value name="noise" /> as noisy as one example.
        </p>
        <Predict
          id="quadruple"
          prompt="Four times the examples: how does the noise change?"
          options={[
            { id: 'quarter', label: 'It falls to a quarter' },
            { id: 'half', label: 'It halves' },
          ]}
          answer="half"
        >
          <p>Noise falls with the square root of the batch size, so four times the examples halves it.</p>
        </Predict>
        <Figure
          id="batch-scene"
          caption="A batch of examples is averaged into one gradient."
          description="Two boxes joined by an arrow: the batch of examples and the gradient they average into."
        >
          <BatchScene />
        </Figure>
      </Beat>
    </Article>
  );
}
```

A figure with controls takes them as `header` or `footer`. The figure then sits in one hairline frame, with a strip
above or below the visual, ruled off from it. `isFramed` frames a figure with no controls, so every figure in an essay
can share the frame; a figure with a strip is always framed. A chart or scene inside an article `Figure` keeps its title
as its accessible name, but prints neither the title nor the description: the figure's number and caption say what it
is. Write the caption for the reader and the chart's title as its name.

Give `Article` a `view` of `'article'` (the default scrolling essay with a contents list), `'present'` (one beat at a
time; Right or Space goes on, and a beat opens at its first declared state), `'static'` (every beat open at its first
state, each figure followed by its description, no script needed) or `'sheet'` (every beat in each declared state, each
figure scaled to fit, its tutor notes, and a list of checks). The sheet names a beat with no figure, a figure with no
description, a player with no `Transport` and a sentence control that changes no figure.

An application whose own navigation lists the beats, such as a rail in an `AppShell`, holds the beat and passes it
through `lessonProps`, and sets `hasContents={false}` so the article shows no second list:

```tsx
<Article
  lesson={lesson}
  locale="en-US"
  title="Why a bigger batch is quieter"
  hasContents={false}
  lessonProps={{ beat, onBeatChange: (next) => next !== null && setBeat(next) }}
>
  {essay}
</Article>
```

Scrolling the essay then moves the rail, and a press in the rail scrolls the essay to that beat.

`recipes/counting-cards.tsx` (story `Recipes/Counting Cards`) is a full example on every layer, and
`recipes/explorable-essay.tsx` is a short one.

### Choose an entry

Every part has a question it answers; `explainerGuide` from `/lesson/spec` lists them with when to use each and an
example. The
[teaching guide](https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/ui-teaching.md#choose-a-part)
writes the guide out.

| Entry           | Main exports                                                                                                       | The author asks                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| `/lesson`       | `defineLesson`, `Lesson`, `useLesson`, `Param`, `Value`, `ParamSlider`, `Playback`, `Transport`, `createTween`     | Which values can the reader change, and who reads them?         |
| `/scene`        | `Scene`, `SceneNode`, `SceneWire`, `SceneAxes`, `SceneCurve`, `SceneCard`, `SceneCells`, `SceneFlow`, `MorphScope` | What is where, and what moves when a value changes?             |
| `/article`      | `Article`, `Beat`, `Figure`, `Scrolly`, `Predict`, `Challenge`, `Term`, `DiagramPart`, `Footnote`, `References`    | What is the order of the argument, and what does the reader do? |
| `/mdx`          | `Essay`, `essayComponents`                                                                                         | Is the essay mostly prose?                                      |
| `/lesson/spec`  | `validateLessonPlan`, `checkLesson`, `describeLesson`, `lessonWalk`, `explainerGuide`                              | Is the plan sound before any component exists?                  |
| `/lesson/agent` | `tutorTools`, `createLearnerTrace`, `summarizeTrace`, `playTour`, `validateTour`, `tourFromTrace`                  | What can a tutor read and do beside the reader?                 |

### Write an essay as MDX

`/mdx` is for an essay that is mostly prose. `Essay` renders a compiled `.mdx` file inside an `Article`, and
`essayComponents` lets the file use Markdown and every teaching part with no imports. The application brings its own MDX
compiler, such as `@mdx-js/rollup`, and a math typesetter if it wants one. Start from the starter:

```sh
pnpm exec mechane-elements-catalog --new-essay my-essay
cd my-essay
pnpm install
pnpm dev
```

The command copies the starter into a new or empty directory, names the package after it and pins `^` this version of
Elements. It writes `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `plan.json` (the lesson as plain
data), `AGENTS.md`, `README.md` and a `src` folder with `lesson.ts`, `figures.tsx`, `essay.mdx`, `main.tsx` and
`mdx.d.ts`. `pnpm dev` serves the essay at `/`, and `?view=present`, `?view=static` and `?view=sheet` show the other
views of the same file. In `main.tsx`, `<Essay lesson={lesson} content={Content} locale="en-US" {...meta} />` renders
the file, and `Content` and `meta` come from `import Content, { meta } from './essay.mdx'`.

For math, an essay file uses `<TeX>` (the article's math part, exported as `TeX`), and `Article` typesets it through its
`math` prop. In the file, a sentence reads `At a rate of <Param name="rate" /> the loss is <Value name="loss" />.` and a
figure is `<Figure id="curve" caption="…" description="…">…</Figure>` inside `<Beat id="…">`. The `view` address
parameter chooses the view unless `Essay` gets a `view` prop.

### Plan and check

Draft the lesson as plain JSON before writing components. A `LessonPlan` names the audience, the one idea, the params,
the derived values and the beats, and each beat may name the figure it shows and what it asks of the reader.
`validateLessonPlan` returns every finding with a path and a sentence, and `checkLesson` gives teaching advice on a
defined lesson. An error means `defineLesson` would refuse it. Advice, such as a beat with no goal or a beat that
introduces two params at once, you may decline:

```ts
import { checkLesson, validateLessonPlan } from '@mechane-ai/elements/lesson/spec';

const result = validateLessonPlan(plan);

for (const finding of [...result.findings, ...checkLesson(lesson)]) {
  console.log(`${finding.severity} at ${finding.path}: ${finding.message}`);
}
```

Three skills cover this work: `plan-lesson`, `write-explainer` and `review-explainer`. `--install-skills` installs them
with the others.

### Teach with an agent

The lesson appears in the UI SDK agent snapshot as a `lesson` entry named by the lesson's title, with the values, the
beat, the reveal step and the running player. Its actions are `setParam`, `setParams`, `showState`, `reset`, `setBeat`,
`next`, `previous`, `play` and `pause`. An `Article` adds a `lesson-progress` entry that an agent can read and cannot
change. `/lesson/agent` builds on that bridge:

- `tutorTools({ agent, lesson, locale, article, answers })` returns tools a model can call: `read_outline`,
  `read_place`, `set_param`, `set_params`, `show_state`, `go_to_beat`, `next`, `previous`, `play`, `pause` and
  `inspect_figure`. Each has a name, a description, an `inputSchema` as JSON Schema and an async `run` that returns a
  plain result.
- `answerSources(articleOutline(children))` from `/article` maps each `Predict` that takes its answer from a lesson
  value (`answerFrom`) to that value. Pass it as `answers`, and the tools leave the value out until the reader commits.
- `createLearnerTrace` records what the reader did, and `summarizeTrace` writes it as plain facts for a tutor prompt.
  Changes an agent makes are left out.
- `playTour` plays a list of steps (`beat`, `step`, `state`, `values`, `say`, `hold`) through the bridge and pauses when
  the reader acts. `validateTour` checks a tour against its lesson, and `tourFromTrace` turns a recorded demonstration
  into one.

```ts
import { createAgent } from '@mechane-ai/elements/agent';
import { answerSources, articleOutline } from '@mechane-ai/elements/article';
import type { LessonTour } from '@mechane-ai/elements/lesson/agent';
import {
  createLearnerTrace,
  playTour,
  summarizeTrace,
  tutorTools,
  validateTour,
} from '@mechane-ai/elements/lesson/agent';

const agent = createAgent();
const title = 'Why a bigger batch is quieter';

// `essay` is the node passed as the children of the `Article`.
const answers = answerSources(articleOutline(essay));
const tools = tutorTools({ agent, lesson, locale: 'en-US', article: title, answers });
const trace = createLearnerTrace({ agent, lesson, article: title });

const tour: LessonTour = [
  { beat: 'noise', state: 'four', say: 'Four examples give a noisy gradient.', hold: 'regular' },
  { beat: 'noise', values: { batch: 64 }, say: 'Sixty-four examples cut the noise to an eighth.', hold: 'long' },
];

const findings = validateTour(tour, lesson);
const player = playTour({ agent, lesson, tour, onSay: (line) => console.log(line) });
const facts = summarizeTrace({ record: trace.read(), lesson, locale: 'en-US', answers });
```

A tutor model calls `tools[0].run()` to read the outline and the others to act. The model never receives a `Predict`
answer before the reader commits it. The
[teaching guide](https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/ui-teaching.md) has the full
reference for every entry.

## Develop and release

From `workspaces/core`:

```sh
pnpm --filter @mechane-ai/elements storybook
pnpm --filter @mechane-ai/elements build
pnpm --filter @mechane-ai/elements build-storybook
```

The component catalog belongs to Elements. Console keeps its application screen examples separately. Both compile the
same source components and use synthetic inputs. The
[component guide](https://github.com/mechane-ai/mechane/blob/main/workspaces/core/docs/components.md) explains
composition, supported states, and browser review. Stories are documentation; they do not create an automatic assertion
suite.

Internal families live in `packages/` and share one manifest. Its explicit exports drive the build and compiled
publication paths. Contracts check family dependencies, public entries, token ownership, and renderer confinement.
Private helpers remain private. Mechane installation releases and Elements releases have independent versions.

The public repository publishes immutable `elements-vVERSION` releases through `publish-elements.yml`. The workflow
rebuilds the reviewed archive, checks its digest, and uses npm trusted publishing with provenance. Package owners
establish that trust once; routine releases need no interactive login or stored npm token.
