---
name: ui-component-usage-guidance
paths: ["packages/browser/elements/**","packages/browser/console-views/**","packages/browser/console/.storybook/**"]
message: Document each public component's purpose, use, alternatives, and status beside its source, and generate the catalog from it.
---

## Rules

Document every public component beside its source with its purpose, when to use it, and a nearby alternative or common misuse.
State in each component's guidance what the application must supply and decide, such as data, formatting, and permissions.
Document each non-obvious input where it is declared and each non-obvious example where it is defined.
Write guidance for what the interface cannot express, such as selection, composition, and misuse, rather than restating input types.
Mark each public component's support status in its source documentation, and define in the catalog what each status promises consumers.

Keep foundations, token use, component selection, and composition guidance in the component catalog beside the examples, not in application documentation.
Keep component guidance in source documentation, examples, or catalog pages, so the generated catalog exposes all of it.
Document the intended meaning and search terms of each name in a finite catalog of choices, such as icon names, beside that catalog's examples.

Generate the catalog and all agent-facing component metadata from component source, examples, and guidance pages, and never maintain a parallel registry.
List every public export in the generated catalog with its guidance and status.
Verify the inputs the catalog extracts for each component against its public interface.
Give coding agents the catalog through its supported query interface, and never read its generated metadata files from product code.

Keep a component private until its public behavior, types, examples, and guidance are complete.
Change a component's guidance and examples in the same change as its behavior or interface, so the catalog never describes another version.

## Checks

Build the catalog and confirm every public export appears with its purpose, usage, alternative, and status.
Compare the catalog's extracted inputs for each changed component with its public interface.
Query the catalog through its agent interface for a changed component, and confirm it returns that component's guidance and the guidance pages.
Search for hand-maintained component registries or metadata files, and for product code that reads generated catalog files.
Review changed public components: does the guidance say when to choose each over its nearby alternative, and what its types cannot express?

## Local adaptations

Use the public `docs/visual-system.md#composition-decisions` as the shared component-selection guide.
Colocated guidance names the containing task, its inset and scroll owner, and the nearby alternative that changes behavior.
Choose one of the five closed page archetypes (`CollectionPage`, `RecordPage.View`, `WorkspacePage`,
`WorkbenchPage` / `Workbench`, `FocusPage`) as the default for every route. Cap each screen or active tab to 1–2 blocks
(one primary surface, or one inset summary strip paired with one primary surface) and move additional views into
unified full-width sticky top tabs on `WorkspacePage` or `RecordPage.View` (`tabs` / `route-tabs`, `>= 2` tabs) or
separate sidebar routes. Tabbed `RecordPage.View` screens place zero `description`, `metrics`, or `hero` content above
the tab bar (put record identity, status, and actions in the top breadcrumb toolbar and move overview content into the
first tab), and any `CollectionSection` rendered inside a tabbed view automatically hoists its search/filter controls
into the tab-bar actions slot. Never wrap tables, metrics, or charts in bordered `Panel` cards; use flat `LinkCard` for
destination links and `ActionCallout` for inline attention strips (`UnsafePanel`, `UnsafeRecordPage`, `UnsafeFigureGrid`,
`UnsafeContentTabs`, `UnsafeAsyncRegion`, and other demoted primitives live in `@mechane-ai/elements/unsafe` and require
a concrete `reason`).
Let the archetypes own intrinsic geometry: full-bleed collections and tables span their containing pane without manual
insets, while `WorkspacePage` (`bleed="inset" | "full" | "reading"`), `RecordPage.View` (`bleed="inset" | "full" |
"reading"`), and `WorkbenchScroll bleed="inset"` apply insets automatically. Use `ThemeProvider` from `/theme` for
document-root light/dark/system theming, `WorkspacePagePlaceholder` / `DetailsPlaceholder` / `ConversationPlaceholder` /
`FieldPlaceholder` for zero-CLS cold shells, `Freshness` for live/stale header status, `ConfirmDialog` for destructive
confirmations, `JsonViewer allowRawToggle` for inspectable structured payloads, `ViewportFrame` for bounded media or
replay canvases, and `ChartGrid` (`layout="auto" | "2-up" | "hero-aside" | "3-up"`) for coordinated multi-chart layouts.
Review the actual composition before adding another surface or layout API. Express a recurring role through a named
slot when the library owns its behavior. Give exceptional geometry an explicit call such as `ReadingColumn`.
Review the default call beside the exception. If callers must coordinate unrelated styling flags or remember a
prose-only prohibition to get the documented result, revise the API and its types before adding instructions.

Make the complete report, primary collection and record examples the starting points for new pages. Their stories
show the containing task, scoped controls, pending and unavailable states, and the component owning width and scrolling.
Keep query, authorization and retained-snapshot decisions with the application. Use `SelectControl` for a finite
single string choice and `Combobox` when option search, rich options, or larger choice sets are useful (`UnsafeSelect`
lives in `@mechane-ai/elements/unsafe` for rare compound select escape hatches).

The public `docs/visual-system.md#geometry-and-alignment` identifies content edges, local report insets, shell cells
and growing rows. Colocated layout and control examples show those relationships in one composition, including native
fields and their placeholders. Guidance names which slot owns an inset and when wrapped content can change height.
Use `NavigationSection` to demonstrate navigation groups; supplied sidebar-header content adds no second gutter.

Distinguish workspace views, titled collections, compact chart captions and prose or form subheadings in the shared
selection guide. Use `CollectionPage` or `CollectionSection` for a titled collection, `WorkspacePage` (and its `tabs` /
`route-tabs`) for overview or multi-view workspaces, and `RecordPage.View` for record detail views. `SectionHeading` is
an internal or `/unsafe` escape hatch (`UnsafeSectionHeading`), not a default primary building block.
A chart's `report` owns its private compact caption; callers supply scoped actions through `report.actions`.
Use `Subheading` within prose or forms. Do not reuse a page heading inside a chart caption or add a public heading-size
choice to erase those roles. An independently scoped collection keeps its standard heading and controls even when nested.

Document explicit `density="compact"` on report actions and matching placeholders, with standard popup and dialog
contents. Show wrapping and coarse-pointer targets beside the default composition. Density selects the control's
shared recipe; it does not propagate through the page or report. Keep the caption quiet inside its one subtle frame,
while preserving page insets and full-width table breakdowns. Charts expose exact values through inspection and accessible values without adding default dialog controls.

The chart report examples place summaries inside their explanatory charts or in `WorkspacePage`'s `summary-and-surface`
body (`bleed="inset"`, `bleed="full"`, or `bleed="reading"`), while `RecordPage.View` applies its per-body or per-tab
bleed (`inset`, `full`, or `reading`) intrinsically. Recipes, use and review skills must demonstrate the same ownership
as the default public composition.
Verify it with `mechane-elements-check` (`oxc-parser` AST checks, including `--max-unsafe=<N>` ratcheting),
`verifyMechaneDocument` (Vitest/JSDOM, including `table-secondary-too-long` and `tab-bar-not-top-level`),
`verifyMechanePage` (Playwright), and `verifyNavigationNoFlash` / `assertNoNavigationFlash` (cached route round-trips),
as well as in the workspace, collection, record and persistent navigation stories at desktop and phone widths.
The Metric examples in `collections/src/record-details.stories.tsx` document formatted values, qualifications,
pending geometry and passive trends. Review the populations and time windows in the consuming application.

Read the selected story beside its component guide. Can a caller choose the appropriate layout and identify which
component owns width, spacing, scrolling and state retention? Document legitimate embedded contexts at that owner.
Compare the same composition at narrow and desktop widths with long text, both themes and coarse-pointer targets.
Keep alignment guides in catalog examples, not a production layout API or a parallel component registry.

The `ui-chart-caption-role` ast-grep rule rejects `SectionHeading` imports and namespace use in the shared chart frame
and private heading. Its examples cover direct imports, aliases and namespace markup. This narrow syntax check does
not establish density, inset ownership or rendered wrapping; review those properties in the compositions above.

Colocated stories, source guidance, and package documentation describe implemented public components.
A component family may document its public parts in one story file. Supported means that the component is part of
the published `@mechane-ai/elements` API, with reviewed behavior, exported types, examples, and maintained guidance.
Console adoption is useful integration evidence, not a prerequisite for supporting a generic library component.
The current library families inherit the `supported` tag from the Storybook preview; Foundations defines its promise
once for the package release. Application-only Screens opt out. This inherited source metadata fulfills each family's
status marking without duplicating a status sentence in every part. Any different support status must be explicit in
that family's metadata and guidance.
Plans and research do not create callable APIs. Keep an unfinished family private rather than exporting a placeholder.

The installed `mechane-elements-catalog` exposes public entry points and runnable recipes. For a recurring
composition failure, query it with the consumer's original task. Exercise its recommended call inside the consumer's
normal shell. Check that the public API and the example agree about which component owns query controls and spacing.
The pinned Storybook extractor does not infer every compound object's props. Document those parts through family
metadata, representative compositions, and the linked source or exported types. Verify whatever inputs the catalog
extracts, but do not claim exhaustive prop tables or add a custom extractor to duplicate the TypeScript interface.

Lucide components supply control and navigation icons without a separate name registry. The original `AgentAvatar`
identity catalog uses stable shape and palette names; its avatar and picker stories show those named choices.
Keep component guidance beside its owner; the Console guide explains application composition and workflows.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `ui-page-surface-nesting` (074): enforced
- ast-grep `ui-chart-caption-role` (074): enforced

<!-- End of the generated block. -->
