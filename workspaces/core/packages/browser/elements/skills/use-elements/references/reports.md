# Loading and inspecting reports

Give the route a `LoadingScope` from `/feedback` with a navigation identity. Keep the shell mounted. A selection change
inside a page should preserve the controls and focus. When a link, history entry or record selection opens a different
destination, retire its outgoing content immediately, including any actions or agent handles for that content. The
destination can render cached content or reserve its pending area (`WorkspacePagePlaceholder` for cold route shells)
while the read or route module loads. A placeholder delay controls only when the placeholder becomes visible.

Use `ReadView` with `ReadState<T>` from `/feedback` for every async surface — or pass `read` directly to
`RecordPage.View`, `CollectionPage`, or `CollectionSection`:

- Renders a geometry-matching placeholder while pending (`WorkspacePagePlaceholder`, `DataTablePlaceholder`,
  `DetailsPlaceholder`, `ConversationPlaceholder`, `PromptInputPlaceholder`, `FieldPlaceholder` from `/feedback`,
  `ChartPlaceholder` with the chart's exact `PlotHeight` and `hasLegend`, `PipelineDiagramPlaceholder`,
  `MediaViewerPlaceholder`, `Metric isLoading`). Never flash `"None"`, `0`, or `EmptyState` while async data is pending.
- Back page reads with a persistent client cache (`@tanstack/db`, `@tanstack/query-core`, or `@tanstack/react-query`)
  rather than ephemeral `useState` + `useEffect` fetches so revisiting a route renders cached data on the first frame
  with zero back-navigation skeleton flash (`mechane/no-ephemeral-page-fetch` and `verifyNavigationNoFlash` /
  `assertNoNavigationFlash` from `@mechane-ai/elements/verify`).
- Renders an inline `EmptyState` with `Retry` on initial failure.
- Keeps usable data mounted quietly during background refreshes, and when a background refresh fails while stale data is
  visible, displays a non-blocking inline failure banner with `Retry` above the retained content instead of dropping the
  error silently.
- Compose derived or paired reads with `mapReadState(read, transform)` and `combineReadStates(first, second)` from
  `/feedback`.
- Surface live subscription / sync health in page headers with `Freshness` (`FreshnessState`:
  `live | syncing | reconnecting | stale(onRetry) | offline(onRetry)`). `onRetry` is type-impossible while `live` or
  `syncing` — never add a manual Refresh button.

Low-level loading primitives (`UnsafeAsyncRegion`, `UnsafeContentReveal`, `UnsafeSkeleton`, `UnsafeSkeletonText`,
`UnsafeSpinner`, `UnsafeButtonPlaceholder`, `UnsafeFieldPlaceholder`) live in `@mechane-ai/elements/unsafe` for custom
escape hatches (standard `FieldPlaceholder` is exported from `@mechane-ai/elements/feedback`; `EventMonth` takes a
`loading` label and placeholder while the visible range is unknown). When using them, keep the same boundary mounted
across pending and ready states so delayed reveal timing and reduced-motion behavior stay intact. On a cold document,
wait for session resolution before showing account navigation or sign-in.

For a custom plot, start with `ChartFrame` and chart tones from `/charts`. Outline filled marks with
`chartToneOutlines`, draw the zero baseline and axes in ink, and set tick text in the mono face, as the shared charts
do. Keep data meaning in the caller. For a calendar heatmap, give each date a square cell, align week columns and day
rows to one gap, and distinguish a missing observation from the lowest score. A visible readout should provide the date
and value on hover and selection. Give keyboard users one tab stop with arrows in the plotted directions. Pointer exit
restores the selected reading.

Inspect a fast cached navigation, hold and release a slow read, then navigate away mid-read. Check that the shell and
filters stay usable, the placeholder reserves the relevant space, and late responses belong to the active selection.
Check a chart on a narrow viewport, with reduced motion, and by keyboard alone.
