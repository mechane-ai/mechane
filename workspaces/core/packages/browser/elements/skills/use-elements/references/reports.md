# Loading and inspecting reports

Give the route a `LoadingScope` from `/feedback` with a navigation identity. Keep the shell mounted. Wrap the entering
page in one `ContentReveal` so its heading and body enter together. A selection change inside a page should preserve the
controls and focus. When a link, history entry or record selection opens a different destination, retire its outgoing
content immediately, including any actions or agent handles for that content. The destination can render cached content
or reserve its pending area while the read or route module loads. A placeholder delay controls only when the placeholder
becomes visible.

Prefer `ReadView` with `ReadState<T>` from `/feedback` for standard async surfaces: it renders the matching placeholder
while pending, an inline `EmptyState` with `Retry` on initial failure, and keeps usable data mounted with `isRefreshing`
during quiet background refreshes (never add a manual Refresh button).

When composing the lower-level boundary directly, render the **same** `AsyncRegion` across a read's pending and ready
states. Pass a skeleton matching the final rendered height as its placeholder (`ChartPlaceholder` with the chart's exact
`PlotHeight` and `hasLegend`, `DataTablePlaceholder` with the table's columns, `Metric isLoading`, and
`RecordPage.Header isLoading` with `hasDescription`). Never flash `"None"`, `0`, or `EmptyState` while async data is
pending. Mounting the region only in the pending branch discards its history and skips the ready fade. Group values a
reader compares together. Keep available filters usable and preserve usable results while refreshing the same selection
(pass `isRefreshing` on `AsyncRegion` `state="ready"`). Use the component's delay and reduced-motion behavior. On a cold
document, wait for session resolution before showing account navigation or sign-in.

For a first read, use a visual skeleton in the space the result will occupy. Keep “Loading events” or an equivalent
short label in the accessible status. For a month view, pass a `loading` label and `SkeletonText` placeholder to
`EventMonth` while the visible range is unknown. Dates and keyboard navigation stay usable while event rows show
skeletons. Omit `loading` when that range has resolved, including an empty result. Keep existing events visible during a
background refresh.

For a custom plot, start with `ChartFrame` and chart tones from `/charts`. Outline filled marks with
`chartToneOutlines`, draw the zero baseline and axes in ink, and set tick text in the mono face, as the shared charts
do. Keep data meaning in the caller. For a calendar heatmap, give each date a square cell, align week columns and day
rows to one gap, and distinguish a missing observation from the lowest score. A visible readout should provide the date
and value on hover and selection. Give keyboard users one tab stop with arrows in the plotted directions. Pointer exit
restores the selected reading.

Inspect a fast cached navigation, hold and release a slow read, then navigate away mid-read. Check that the shell and
filters stay usable, the skeleton reserves the relevant space, and late responses belong to the active selection. Check
a chart on a narrow viewport, with reduced motion, and by keyboard alone.
