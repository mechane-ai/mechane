# mechane elements components

Use the component catalog in [`mechane-ai/elements`](https://github.com/mechane-ai/elements) (developed in
`mechane-ai/mechane-elements-factory` and consumed here from npm as `@mechane-ai/elements`) to choose a maintained
component and copy its recommended composition, or query it locally with
`pnpm --filter @mechane/console exec mechane-elements-catalog`. From `workspaces/core`,
`pnpm --filter @mechane/console storybook` serves Console application screen examples. Both use fixed synthetic data
without live application services.

**Supported** means a component belongs to the published `@mechane-ai/elements` API and has maintained behavior, types,
guidance, and synthetic catalog examples. Console adoption provides additional integration evidence; a generic library
capability does not need a Console screen to be supported. Library stories inherit the `supported` catalog tag, whose
promise is defined once in Foundations for the package release. Application-only Screens opt out. Plans do not create
callable APIs.

One npm package contains fifteen families: foundations, core, forms, overlays, feedback, navigation, layout,
collections, content, AI, charts, kits, teaching, unsafe, and verify. Its manifest and named entry-point exports define
the API. Colocated stories explain use; there is no parallel component registry. mechane consumes published
`@mechane-ai/elements` releases from npm into its Console build.

UI SDK is the interaction layer for mechane elements. Build with public mechane elements components first. Inside
mechane elements, choose the matching UI SDK primitive or compose an existing SDK-backed component. A specialized
interaction such as inspecting a chart or querying a collection can define its own UI SDK primitive. Native document
structure and passive text need no agent action. Table computation, chart geometry, Markdown, source highlighting and
streaming scroll each retain their specialized renderer or algorithm. Base UI remains behind narrow utilities such as
CSP-provider compatibility; apps consume mechane elements entry points. See the
[UI presentation contract](../.contracts/065-ui-presentation-boundaries/CONTRACT.md) for the maintained import boundary.

Applications can explicitly connect to the SDK runtime through `createAgent` from `@mechane-ai/elements/agent`. Supply
an `allow` policy for the actions the host intends to offer. The connection can inspect available actions and invoke
them through the same controls that report intent to the application. Keep authorization at the operation owner. The
[collection agent example](https://github.com/mechane-ai/elements/blob/main/packages/collections/src/agent.stories.tsx)
shows a scoped connection to a real query.

The [package guide](https://github.com/mechane-ai/elements/blob/main/README.md) covers installing the npm package and
its compiled CSS.

The [visual system](visual-system.md) explains shared geometry and visual roles. Single-line controls default to
standard density; choose compact explicitly for scoped report actions. The
[geometry guide](visual-system.md#geometry-and-alignment) owns their sizing and coarse-pointer targets.

Body text, captions, section headings, and record titles use their respective typography roles. Small radii soften
controls; page frames and shared dividers stay square.

## Add or change a component

1. Choose an existing family and neighboring composition. Reuse its control behavior, tokens, and named variants. Add a
   token only for a reusable visual decision that existing roles cannot express.
2. Choose the [task's composition](visual-system.md#composition-decisions). Let its parent own spacing and scrolling.
   Use DataTable for comparable records and declare its search and filter ownership.
3. Keep pointer hover, press, keyboard focus, pending, unavailable, and selection states distinct. Repeated navigation
   stays immediate. Delegate focus and dismissal to the matching SDK-backed component.
4. Add useful synthetic catalog examples. Inspect long text, narrow layouts, both themes, empty and failed content, and
   the changed keyboard interaction. Compare pending and loaded geometry in the same composition.
5. Review the final source against the scoped contracts and run the package checks. Inspect the built catalog and an
   actual consuming page. Keep temporary screenshots and geometry probes outside source; retain automated tests only
   under the repository's test-curation policy.

Structural spacing uses 4, 8, 12, 16, 24, and 32px roles. The 2px token handles fine metadata separation. Border widths,
glyph dimensions, and measured optical padding are geometry, not new layout scales. Avoid section-specific margins that
duplicate a parent gap. A count and badge share a Row; a label and control share a Field.

A page title normally stands alone. Preserve descriptions supplied by records and explanations of unavailable or
restricted content. Avoid subtitles that merely narrate a page's purpose. Give every edge one border owner and every
fixed region an explicit divider; content must not scroll behind an unseparated command.

## Choose

| Need                                           | Owner and guide                                                                                                                                                                                                          |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Actions, form fields, and choices              | [Core controls](ui-controls.md): native forms, UI SDK interactions, and controlled values.                                                                                                                               |
| Decisions, disclosure, and feedback            | [Feedback](ui-feedback.md): overlays, loading, status, and generic Trace activity.                                                                                                                                       |
| Application shell and split panes              | [Layout stories](https://github.com/mechane-ai/elements/blob/main/packages/layout/src/app-shell.stories.tsx) and [resizing](https://github.com/mechane-ai/elements/blob/main/packages/layout/src/resizable.stories.tsx). |
| Comparable records, dates, and commands        | [Collections](ui-collections.md): prepared rows, stable selection, and application-owned operations.                                                                                                                     |
| Source, changes, recorded output, and playback | [Content](ui-content.md): UI SDK file navigation, code and diff views, bounded inspection, and media playback primitives.                                                                                                |
| Conversations and agent workflows              | [AI](ui-ai.md): prompt composition, live-edge scrolling, citations, approvals, and recipes.                                                                                                                              |
| Trends, distributions, and relationships       | [Charts](ui-charts.md): explicit measurements, values, and linked inspection.                                                                                                                                            |
| Explorable explanations and lessons            | [Teaching](ui-teaching.md): one lesson store, diagrams with identity, essays and tutor tools.                                                                                                                            |
| Shared visual roles                            | [Token foundations](https://github.com/mechane-ai/elements/blob/main/packages/foundations/src/tokens.stories.tsx).                                                                                                       |

Each family’s metadata describes its root and public parts, their alternatives, and the decisions the application must
supply. Components accept presentation values; resource mapping, authorization, routing, and requests stay with their
application owners. Use a component’s named variant before adding placement styles.

The [composition decision table](visual-system.md#composition-decisions) distinguishes inset content, full-width rows,
bounded collection viewports, record pages and self-contained reports. Start there before adding a wrapper.

Compound APIs such as Field and Dialog are documented through their family compositions and exported types. Inferred
Storybook prop tables are partial with the pinned compiler. Read the owning source types for inherited native and UI SDK
props; the tables are not an exhaustive API reference.

Import variables from `@mechane-ai/elements/tokens.stylex` and compile-time constants from
`@mechane-ai/elements/constants.stylex`. StyleX needs their direct definitions; the consumer compiles constants
alongside its styles. Variables are CSS values; chart scales need numeric geometry in the caller’s unit. Shared page
insets, toolbar height, and section gaps live in the foundation's `pageGeometry`; other shell measurements belong to
`elements/layout`. Light and dark themes share the same roles. Wrap the application root in `ThemeProvider` from
`@mechane-ai/elements/theme` (or apply `applyDocumentTheme` / `themeProps` directly to the document root in SSR shells)
so portaled controls inherit the active theme automatically.

Use CSS `calc()` when deriving CSS dimensions from imported StyleX constants. JavaScript arithmetic on a transformed
token can emit an invalid declaration even when TypeScript accepts it. Inspect the compiled value and the resulting
geometry. Likewise, conditionally applied styles must preserve their base values; verify both desktop and narrow
layouts.

Keep the compact desktop type and spacing scale. Text-entry controls use 16px text on coarse pointers, and standalone
controls provide 44px touch targets. Hover styles apply only to a fine pointer that supports hover. Shared tokens own
these decisions so applications do not repair individual controls.

Where hover and press have different colors, exclude `:active` from the hover selector. Media-conditioned hover styles
can otherwise outrank unconditional pressed styles. Verify the computed pressed state rather than only its declaration.

Keep buttons, tab selection, tooltips, and refreshes immediate. Dialogs fade and scale slightly; drawers follow their
edge and the user's swipe. Reduced motion removes transition time. UI SDK owns overlay focus, dismissal and presence.
Use the public parts instead of adding timers or a second overlay state machine.

## Compose

Button performs an action; TextLink is an anchor. An icon-only action always needs its own accessible label, even when a
Tooltip is present. Button’s `variant` controls emphasis, `tone` describes intent, and `isPending` prevents duplicate
activation. The application owns the asynchronous operation and its recovery.

Place SkipLink before application navigation. Its `href` points to the main content's stable ID. It becomes visible
immediately on focus; the destination must accept focus. The keyboard-navigation story demonstrates this composition.

Pending actions keep focus and reserve space for both labels. Unavailable actions remain disabled. Use concise labels
that describe the operation; a refresh failure belongs beside the retained content, not in a replacement empty screen.

Use the five closed page archetypes inside `AppShell`: `CollectionPage` for full-width searchable/filterable lists,
`RecordPage.View` for full-page record details, `WorkspacePage` for 1–2 block overviews and multi-view workspaces,
`WorkbenchPage` / `Workbench` for simultaneous-context split panes, and `FocusPage` for centered single-column tasks.
Both `WorkspacePage` and `RecordPage.View` provide unified full-width sticky top tabs (`tabs` and `route-tabs`, minimum
2 tabs); tabbed `RecordPage.View` disallows `description`, `metrics`, and `hero` above the tab bar (keep compact
identity metadata in `meta` and move overview content into the first tab), and a hosted `CollectionSection`
automatically hoists its search, filter, and action controls into the tab bar. Use `bleed: 'full' | 'inset' | 'reading'`
for intrinsic geometry, `SettingsSection` and `SettingsRow` for aligned settings fields, and `railFooter` on `AppShell`
to group utility navigation and the account menu cleanly. Demoted low-level wrappers (`UnsafePageLayout`,
`UnsafePageSection`, `UnsafePageInset`, `UnsafeRecordPage`, `UnsafePanel`, etc.) live exclusively in
`@mechane-ai/elements/unsafe` and require a concrete `reason`.

Field associates its label, description, and error with the input. Native input events remain available. Choose a
controlled value with its change callback or an uncontrolled default value. A read-only value remains selectable; a
disabled control is unavailable. The
[form example](https://github.com/mechane-ai/elements/blob/main/packages/forms/src/forms.stories.tsx) shows native
validation and local draft state. Use `FormActions` for the submission row; its parent owns separation from the
preceding fields. Buttons, inputs, selects, comboboxes, and their grouped forms share the same outer control geometry.
Named variants express emphasis and intent; there is no consumer size, padding, or radius choice. Multiline text entry
retains its content height.

Use the public overlay parts. Compose a trigger through `render` and pass placement to `Popup`. The popup owns its
portal and positioner. An icon-only trigger needs a label even when it has a tooltip. A rendered link keeps its anchor
semantics. The
[Dialog examples](https://github.com/mechane-ai/elements/blob/main/packages/overlays/src/dialog.stories.tsx) show
trigger composition.

StyleX owns appearance, density and the focus treatment. A part's `xstyle`, where supported, accepts typed placement
properties such as width or alignment. Forward the supplied ref, handlers, DOM attributes, class and style when
composing a part through a render function.

Keep a successful result mounted during refreshes without manual Refresh buttons. Surface subscription health with
`Freshness`, and back page reads with a persistent client cache (`@tanstack/db` or `@tanstack/query-core`) so revisiting
a route renders cached content on the first frame with zero skeleton flash (verified with `verifyNavigationNoFlash`).
Use `ReadView` (`ReadState<T>`, `mapReadState`, `combineReadStates`) from `/feedback` — or pass `read` directly to
`RecordPage.View`, `CollectionPage`, or `CollectionSection` — and `EmptyState` for a successful empty result. The
application decides when access loss or a resource change requires clearing data.

`ReadView` requires a `read` state, accessible `label`, and destination-specific `placeholder`. Pending reserves the
placeholder geometry immediately and reveals it after two seconds with a 120ms entrance. Ready content enters in 80ms;
ready-at-mount and failed content appear immediately. Reduced motion removes the fades, and completion never waits for a
minimum loading duration. Failed refreshes over retained content render a non-blocking inline stale-data banner with
`Retry`.

`LoadingScope identity={navigationIdentity}` shares one initial clock across a page. A new identity resets pending
presentation without keying or remounting ready children. A later transition back to pending within the same scope
starts a fresh delay. Ordinary callers do not configure timing.

Use domain placeholders matching each destination's layout: `WorkspacePagePlaceholder` (`/layout`),
`DataTablePlaceholder` and `DetailsPlaceholder` (`/collections`), `FieldPlaceholder` (`/feedback`),
`ConversationPlaceholder` and `PromptInputPlaceholder` (`/ai`), `PageNavigationPlaceholder` (`/navigation`),
`ChartPlaceholder` (`/charts`), `MediaViewerPlaceholder` (`/content`), and `Metric isLoading`. Placeholders are
decorative and noninteractive. Low-level primitives (`UnsafeAsyncRegion`, `UnsafeContentReveal`, `UnsafeSkeleton`,
`UnsafeSkeletonText`, `UnsafeButtonPlaceholder`, `UnsafeFieldPlaceholder`) live in `@mechane-ai/elements/unsafe`.

## Data and content

Use `CollectionPage` or `CollectionSection` for every searchable or filterable list, and reserve standalone `DataTable`
strictly for static breakdowns (`query={{ mode: 'static', reason }}`). Every table requires `rowAction` (`{ href }` or
`{ onAction }` for clickable entity rows, or `{ mode: 'static', reason }` for static reference rows). Pass already
prepared rows; sorting, query state, pagination, and eligibility belong to the application while virtualization bounds
the rendered rows. Prefer declarative `tableColumns.*` factories so every column gets its semantic `role` (`primary`,
`text`, `status`, `number`, `timestamp`, or `actions`), concise `secondary` subtext (never prose), and matching
header/cell alignment.

Use `Trace` for ordered activity and disclosure, `JsonViewer allowRawToggle` for inspectable structured payloads,
`ViewportFrame` for bounded media or replay canvases, `Waterfall` for supplied temporal evidence, and `RelationGraph`
for explicit relationships. Charts receive prepared measurements, formatters, units, and missing-value meaning. They do
not query a backend, compute an embedding, or turn a page of records into an installation-wide total.

Use `Markdown` for supplied text and `CodeBlock` for source. Renderers preserve readable text before optional heavy code
loads. Applications redact private values before passing them in. Remote media, links, and embedded content have
explicit presentation policies; recorded output never becomes an executable terminal or web preview.

Conversation owns scroll anchoring while the application owns message identity and transport. PromptInput receives a
draft and reports submission. Approval receives an identified pending decision and reports intent. Neither component
assumes that a click or a successful request means the underlying operation has completed.

## Review

Start with each family’s first example or **Recommended** story. Other stories show supported variants and meaningful
states. Narrow examples cover layouts that change behavior, including tables, navigation, tabs, and Waterfall. Long
labels and unknown values stay part of those maintained examples.

Use Storybook’s accessibility panel, then inspect keyboard order, visible focus, labels, announcements, dismissal, and
focus return. The catalog does not import Console global styles, so components must own their appearance. Automated
accessibility results alone do not establish complete accessibility.

Use the theme toolbar to switch the entire preview between light and dark, including portaled menus and dialogs. The
viewport control reviews the same examples at narrow widths. Open disclosures and popups in both themes; a closed
trigger does not show the panel's layout. Source disclosures use the same Collapsible as activity views. Cartesian Chart
data actions open the shared Dialog with keyboard focus return.

`pnpm --filter @mechane/console build-storybook` uses the application’s React and StyleX compiler settings (mechane
elements’ own Storybook catalog builds in `mechane-ai/mechane-elements-factory`). Stories are developer documentation:
the preview removes the inherited test tag, and no play assertion runs by default. Add a retained interaction check only
for a consequential gap under the repository’s test-curation rules. Browser acceptance against the packaged Console
remains necessary for application wiring and real requests.

The Collection interactions catalog composes the shared search/filter mechanics with a page title, navigation and a
table. Review its pending, failed and ready states at the same width. The application retains the query and read state;
the controls retain local disclosure and focus state.
