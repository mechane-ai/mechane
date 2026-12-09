---
name: review-elements
description:
  Review a page built with Mechane Elements before it ships. Use after building or changing UI with
  `@mechane-ai/elements`, or when asked to check keyboard access, loading states, narrow layouts, themes or agent
  access.
---

# Review an Elements page

Run the page in a browser and use it. A passing type check says nothing about focus, loading or layout. Report what you
checked, what failed and what you could not check. For an explorable essay built with the teaching layers, also follow
the `review-explainer` skill, which checks whether it teaches.

## 1. Keyboard alone

Put the pointer away and complete the page's main task.

- Tab reaches every control once, in reading order, with a visible focus ring.
- A table's row actions, a control row, a chart, a timeline, tabs and a segmented control are each **one** Tab stop.
  Arrow keys move inside them. Another Tab stop inside one of these means a wrapper is fighting the component.
- Enter or Space activates. Escape closes the top layer only: a readout before its dialog, a menu before its drawer.
- Closing a dialog, menu or popover returns focus to what opened it. After a save, focus lands on the result.
- Text entry keeps its keys. A shortcut does not fire while the reader types.

## 2. Every read state

Hold a slow read, fail one, and return an empty result.

- Try an immediate result, then hold a slow first read and release it while the placeholder fades in. Only the slow read
  needs a visible placeholder. Check for one delayed loading announcement, stable focus and a smooth reveal. Never flash
  `"None"`, `0`, or `EmptyState` while async data is pending; size every placeholder to match the final rendered height
  (`WorkspacePagePlaceholder`, `ChartPlaceholder`, `DataTablePlaceholder`, `Metric isLoading`, `RecordPage.View` `read`
  - `placeholder`) so the heading, charts, and dividers retain their positions with zero layout shift. Repeat a
    background reconnect with a row under the pointer.
- A refresh keeps the last result, its focus and any draft on screen, with quiet status (`Freshness`) or an inline
  failure banner with `Retry` (`ReadView`) beside it.
- A failed first read shows an `EmptyState` with Retry in place. A successful empty result shows an `EmptyState`.
- A failed refresh keeps usable content in place. In `ReadView`, confirm the non-blocking stale-data failure banner
  renders with an inline `Retry`. For a collection, open the header's failure control and reach the recovery action.
  Check that the same failure is reported once.
- Hold a destination read or route module open. Activate its link, then try Back and Forward. On the first rendered
  frame the old heading, rows and record actions have left the changing region, and the shell stays usable. Release
  responses out of order and confirm only the current destination can appear. Repeat for a record selected by URL.
- A pending save disables a second submit. A failed save keeps the draft.

## 3. Width and pointer

Check 360 pixels wide, a tablet width and a wide desktop.

- The page never scrolls sideways. A wide table or plot scrolls inside its own region.
- Check the collection title and its collapsed search and filter controls together at each width. Long titles can wrap
  while controls remain reachable. Explicitly opening a filter may reveal additional content.
- With a coarse pointer, standalone controls give 44px targets and text fields use 16px text.
- Compare the left and right bounds of a section heading, its table and the containing pane. All three span the same
  width, including at phone width. Compare text positions inside cells separately.
- In the expanded sidebar and phone drawer, compare the workspace selector's outer edges with the surrounding navigation
  row backgrounds. Collapse the sidebar and check the selector and its Tab stop disappear.

## 4. Theme and motion

- Switch to the dark theme and open every menu, dialog, popover and tooltip. A portaled panel in the wrong theme means
  the theme is not on the document root.
- Turn on reduced motion. Fades and slides stop, and nothing waits for an animation to finish. A scene lands on its new
  state at once and a `Playback` jumps to its end.

- For recorded motion, seek forward and backward across a measured change. Check its exact tick, including on the
  keyboard. Drag during playback, leave the viewport and enable reduced motion while playing. The paused frame must stay
  readable and the controls must keep their place. Compare the same tick in the poster and the player. In Inspect,
  select an actor by pointer and keyboard, scrub its metric history, reopen the shared view, and verify that all arms
  share the camera.

## 5. Honest content

- Unknown is not zero. A missing value shows as unavailable, and a chart draws a gap.
- Try the longest real name, a large number, an empty optional field and a single row.
- Dates and numbers carry a unit, and come from a formatter with an explicit locale and time zone.
- An icon-only button has an accessible name. A chart's title says what was measured and for which period. Review a
  chart further in section 8.

## 6. What an agent sees

When the app enables the bridge from `/agent`, print `agent.snapshot()` on the page.

- Every component has a label a person would recognize.
- The listed actions match what the visible controls can do right now. A disabled control offers no action.
- No credential, private draft or hidden record appears in a label, an item or a result.
- A step an agent takes produces the same request and the same pending state as a person's press.

## 7. Read the code once

- Imports come from `@mechane-ai/elements` entries. No second component library renders the same kind of control.
- No class or inline style changes a control's size, padding, radius or focus ring. `xstyle` carries placement only.
- No custom `onKeyDown`, tooltip or scroll effect duplicates what the component already does.
- Each value has one owner: controlled with its callback, or an uncontrolled default.
- The server authorizes every read and mutation. The UI's disabled state is not the permission check.

## 8. Figures

Run this pass on every page with a chart, a kit component or a figure spec. Look at the figure, then read its footnote
and its readout.

- **After a chart change, look at the wall first.** When you changed a chart in the Elements source, open `Charts/Wall`
  in the Elements Storybook before the page. It is one page that draws every registered chart from its `chartGuide`
  example through `Figure`, with one story per family and an `All` story. Compare the changed chart's frame, axes,
  ticks, legend, readout, footnote and states with its neighbors, in the light and dark themes and at phone width. A
  chart that looks different from the others there is wrong before any page uses it. The wall is part of the Elements
  Storybook, so an app with only the installed package has no wall. There, compare the figure with its `example` in
  `chartGuide`.
- **One hue per thing.** The same model, run or series has the same hue in every figure, table and sentence on the page.
  A `ToneScope` names the ids. A hue that changes between figures means an id differs or a scope is missing.
- **Linked figures answer together.** Inside a `ChartLink`, hover a row or a point and check that the same id is marked
  in each other figure. A figure that stays still has a different id for the same thing.
- **A spec from JSON validates.** For a figure drawn from a spec, `validateFigureSpec` returns `ok`, or the page shows
  its `message`. An invalid spec in the figure itself shows the same reason in place of the chart.
- **Declared formats and units.** Every number comes from a declared format with a `locale`, and every axis title names
  its unit. A time format names its time zone. No formatter function appears in the props.
- **Bars start at zero.** A bar, histogram or area that starts elsewhere misleads. Dots and lines may use a fitted
  range.
- **Log axes are named.** A log or symlog axis says so in its title. A log axis holds no zero or negative value.
- **Missing is hollow.** A missing value is a hollow mark, a gap or "Unavailable", never zero. A zero is drawn as zero.
- **Partial data states its coverage.** A sample or a window shows how much it draws, such as "1,000 of 48,000 points",
  beside the title.
- **Source and transforms in the footnote.** The footnote names where the data came from and each step the app applied:
  smoothing, binning, quantile method, sample.
- **One meaning per channel.** A dashed stroke is modelled, a pale band is uncertainty, gray is context, and size has a
  legend. No second value axis on one plot.
- **Reachable by keyboard.** The plot is one Tab stop. Arrow keys inspect, Enter selects, and Escape closes the readout.
  A range or a pan has a keyboard path.
- **Readout text is present.** The inspected record states its exact values in text, and the exact-value table lists
  every record.
- **Limits are respected.** The page stays inside each chart's `<chart>Limits` and names its window or aggregate. A
  chart that refuses input shows the reason, not a blank.
- **States match.** Loading holds the final geometry, empty says why, and invalid names the problem.
- **Dark theme and phone width.** In the dark theme, marks and labels keep their contrast. At 360 pixels, labels do not
  overlap, the readout stays in view, and the plot does not scroll the page sideways.
- **No statistic in the chart.** The app computed every quantile, density, bin and fit, with a named transform.

## 9. Editorial restraint & layout defaults

- **Automated gates first.** Run `pnpm exec mechane-elements-check src` (pass `--max-unsafe=<N>` during migration;
  `oxc-parser` AST check covering 16 rules: `no-refresh-button` including `aria-label` / `title` / refresh icons,
  `max-blocks-per-view`, `no-detached-table-query`, `no-panel-card-bloat`, `no-prose-in-table-secondary`,
  `no-ephemeral-page-fetch`, `no-unsafe-import`, `no-unsafe-without-reason` >=10 chars + aliased imports,
  `no-inline-style`, `no-adhoc-layout-classname`, `no-raw-html-controls`, `no-segmented-control-overcrowded`,
  `no-dual-controlled-props`, `no-nested-page-archetypes`, `no-ui-sdk-alongside-elements`, and `parse-error`). Assert
  structural DOM invariants synchronously in Vitest/JSDOM with `verifyMechaneDocument(root?, options?)`, live browser
  geometry in Playwright with `verifyMechanePage(page, options?)` and `formatVerifyReport(report)`, and zero
  back-navigation skeleton flash with `verifyNavigationNoFlash(root?)` / `assertNoNavigationFlash(root?)` from
  `@mechane-ai/elements/verify` (covering `table-in-inset-bleed`, `chart-in-full-bleed`, `tab-bar-not-top-level`,
  `flush-tab-to-full-bleed-gap`, `cell-alignment-mismatch`, `table-secondary-too-long`, `too-many-toolbar-actions`,
  `segmented-control-overcrowded`, and `navigation-flash`).
- **Zero manual Refresh buttons.** Reject any `Refresh`, `Reload`, or `Refetch` button, icon-only refresh trigger, or
  toolbar action. Live reads update quietly while keeping authorized content mounted; show live/syncing/reconnecting
  state with `Freshness` (which only renders `Retry` when `stale` or `offline`), and expose `Retry` only inside inline
  failure states (`ReadView`, `EmptyState`, or a collection header failure popover).
- **`<= 2` blocks per view & unified top full-width tabs.** Each screen or active tab renders at most 1 primary surface
  (optionally paired with 1 summary strip). Require `WorkspacePage` or `RecordPage.View`
  `body={{ kind: 'tabs' | 'route-tabs', ... }}` (`>= 2` tabs) or separate sidebar routes whenever a view would otherwise
  stack 3+ sections. Tabbed `RecordPage.View` renders zero `description`, `metrics`, or `hero` content above the tab bar
  (compact identity metadata lives in `meta`; overview content moves into the first tab), and a hosted
  `CollectionSection` hoists its controls into the tab bar automatically. Never nest page archetypes inside each other.
- **Header-fused queries, clickable rows & short aligned subtext.** Searchable or filterable lists must use
  `CollectionPage` or `CollectionSection` so search and filter controls sit inside the title header or parent tab bar —
  never a detached query toolbar above a `DataTable`. Standalone `DataTable` is strictly
  `query={{ mode: 'static', reason }}`. Every table requires `rowAction` (`{ href }` / `{ onAction }`, or explicit
  `{ mode: 'static', reason }`). Keep `tableColumns.*` `secondary` subtext concise (no prose sentences) and
  numeric/timestamp columns right-aligned.
- **Intrinsic geometry & zero card bloat.** Metrics use flat `MetricGrid`, lists use full-width `CollectionPage` /
  `CollectionSection` / `DataTable` (`bleed="full"`), charts sit in `WorkspacePage` `bleed="inset"` or `ChartGrid`,
  destination cards use `LinkCard`, inline decision strips use `ActionCallout`, and prose/forms render inside
  `RecordPage.View`, `WorkspacePage` `bleed="reading"`, or `ReadingColumn` — never wrap tables, metrics, or charts in
  bordered `UnsafePanel` cards or manual `UnsafePageInset` wrappers.
- **Zero floating clutter on hover.** Hovering table rows must not pop tooltips over adjacent rows, and hovering charts
  must use inline readouts that never obscure curves or clip at container edges.
- **Read the first screen.** Remove explanatory rows that repeat labels or narrate ordinary interaction. Separate
  dashboards (KPIs and charts in `WorkspacePage`) from full collection lists (`CollectionPage`) so each route owns one
  job. Full-page `RecordPage.View` drill-down is mandatory for collection rows: verify a user can open a record, copy
  its URL, and return to their place. Reject right-edge slide-out inspector drawers and list pop-out panels over
  collections; reserve `WorkbenchPage` / `Workbench` for genuine simultaneous-context workflows.
- **Bounded scope controls.** Never render unbounded entity lists (worlds, apps, tenants) as `SegmentedControl` pills in
  a page header (cap at 2–4 fixed options, no `.map`); require `Combobox`, `SelectControl`, `CollectionPage` filters,
  `WorkspacePage` `scopeControl`, or `AppShell.sidebarControls` instead.
- **Pinned shell & area-forking rail.** Scrolling `<main>` keeps the rail and sidebar fixed; rail icons fork top-level
  areas rather than duplicating sidebar links; theme and environment controls live behind `railFooter` Settings.

Not covered by this review: a real screen reader, a physical touch device and right-to-left text. Say so in the report
unless you ran them.
