---
name: ui-presentation-boundaries
paths: ["packages/browser/elements/**"]
message: Render supplied data and report intent; leave requests, routing, identity, and domain decisions to applications.
---

## Rules

Render presentation components from explicit input values and report user intent through callbacks.
Keep requests, caches, routing, authentication, authorization, persistence, validation policy, analytics, and domain decisions in the application.
Do not import application source, network or API clients, routers, data-fetching or cache libraries, credential stores, or generated transport types into presentation code, including through type-only or relative imports.
Accept presentation-shaped records; the application converts API responses, query results, and stored models before passing them in.
Let the application map domain concepts onto presentation choices, such as an order status onto a badge tone.
Receive internal navigation through an application-supplied link renderer or destination value, not through a router import.
Render the permission state the application supplies instead of deriving access decisions in presentation.
Pass independently loaded regions into a component as ready content through named slots, never as pending requests for the component to resolve.

Limit a shared component library to product-neutral visual and interaction primitives, such as controls, layout, typography, and tokens.
Keep product entities, status mappings, and business rules out of the shared component library.
Keep the shared component library independent of every application and feature presentation package that consumes it.

Keep a feature view's components, presentation types, display formatting, styles, and examples together in one folder or package.
Do not split one view between a presentation package and application-local components.

Give each third-party UI library one stated responsibility, and import it only inside the components that wrap it.
Declare dependencies used only by examples or the component catalog as development dependencies.

Keep every presentation component renderable in isolation from synthetic inputs, without application context, live services, network access, or credentials.

## Checks

Inspect changed presentation manifests and imports, including type-only and relative imports, for application, transport, routing, or data-access dependencies.
Render each changed component in isolation from synthetic inputs with no application context or services.
Trace one user action from its presentation callback to the application handler: does the application own the request and the domain decision?
Review new shared-library exports: does any export name a product concept, status mapping, or business rule?
Review changed presentation event handlers and lifecycle code for requests, persistence, or cache work, which an import check cannot see when it arrives through an injected function.

## Local adaptations

This contract governs one published package, `@mechane-ai/elements`. Its fifteen families live under
`elements/packages`, with one manifest, version, build, and stylesheet. `console-views` may use Mechane records and
domain formatting under contract 113. A resource view does not need a duplicate type for each shared API record.

The family graph permits these dependencies:

| Family        | Other families it may consume                                                                                |
| ------------- | ------------------------------------------------------------------------------------------------------------ |
| `foundations` | None                                                                                                         |
| `core`        | `foundations`                                                                                                |
| `overlays`    | `foundations`                                                                                                |
| `forms`       | `foundations`, `core`, `overlays`                                                                            |
| `feedback`    | `foundations`, `core`                                                                                        |
| `navigation`  | `foundations`, `core`, `forms`, `overlays`                                                                   |
| `layout`      | `foundations`, `core`, `overlays`, `navigation`, `feedback`                                                  |
| `collections` | `foundations`, `core`, `forms`, `overlays`, `feedback`, `layout`                                             |
| `content`     | `foundations`, `core`, `forms`                                                                               |
| `ai`          | `foundations`, `core`, `forms`, `overlays`, `content`, `feedback`                                            |
| `charts`      | `foundations`, `core`, `forms`, `overlays`, `feedback`                                                       |
| `kits`        | `foundations`, `core`, `forms`, `overlays`, `feedback`, `layout`, `collections`, `content`, `charts`         |
| `teaching`    | `foundations`, `core`, `forms`, `overlays`, `feedback`, `navigation`, `layout`, `content`, `charts`          |
| `unsafe`      | `foundations`, `core`, `forms`, `overlays`, `feedback`, `navigation`, `layout`, `collections`                |
| `verify`      | None                                                                                                         |

Import another family through a declared public entry. The registry explicitly permits shared foundations for
accessibility, controlled state, control and header styles, style composition, overlay geometry, popup styles, and query
frame isolation (`query-frame-context.ts`, reset automatically inside `Dialog.Popup` and `Popover.Popup`) without
exposing them to npm consumers. Import token definitions directly, as contract 114 requires. Foundations and verify
import no other family.
Catalog stories may compose public entries together. Applications compose charts, layout, content, and AI without
adding reverse dependencies. Keep the sidebar context with its layout owner and shared chart geometry with charts.
Collections and AI use feedback's skeleton primitives to reserve table and composer geometry; feedback does not depend
on either family.

The root entry contains basic controls, text, surfaces, and disclosure. It must not re-export heavier families.
Focused dates, commands, Markdown, code, diff, tree, and chart entries import only their required capabilities.
The chart root exposes shared frames, legends, and types rather than importing every geometry implementation.

Give each implementation library one job inside its owning family:

| Library | Owner and responsibility |
| --- | --- |
| UI SDK core and React | Interactive primitives, controlled changes, keyboard navigation, focus and overlay lifecycle in the family owning each interaction. |
| Lucide | Control and navigation icons with shared sizing. |
| StyleX | `foundations/src/tokens.stylex.ts` defines shared visual roles; components own their styles. |
| TanStack Table | `collections` models prepared rows; the UI SDK virtualizer bounds their rendered window. |
| Pierre Highlights and Diffs | `content` owns tokenization and diff rendering. |
| Streamdown | `content` parses supplied Markdown through Elements renderers. |
| Plot kernel | `charts` owns scales, ticks, paths and layouts over UI SDK number helpers, and renders geometry from supplied presentation records. |

`AgentAvatar` owns its finite catalog of original identity glyphs. Their stable names are presentation data, not a
second control-icon vocabulary. The forms picker reports an appearance choice; the application owns its persistence.

Implement new interactive Elements with UI SDK or compose other Elements. Keep one owner for each interaction.
Use semantic HTML and StyleX for static output. Record any specialist behavior retained by a family with the
capability and browser check it requires. Product code imports Elements public entries.

The application supplies resource reads, mutations, routing, permissions, and record-to-presentation mappings.
The `/theme` entry exports both `ThemeProvider` / `useTheme` / `applyDocumentTheme` and low-level `themeProps` so apps
can sync system/light/dark preference onto the document root without duplicating theme plumbing.
The `/csp` entry carries the application-supplied nonce to component styles. Applications own the security policy,
nonce generation, and hydration handoff; components must not generate a replacement nonce or relax that policy.
The `/verify` entry (`verifyMechaneDocument`, `verifyMechanePage`, `verifyNavigationNoFlash`, `assertNoNavigationFlash`,
`formatVerifyReport`) has zero internal family dependencies and verifies rendered DOM geometry and cached route revisit
invariants in Vitest/JSDOM and Playwright.
The declared package edges and dependency-cruiser enforce import boundaries. Storybook builds the same components
from synthetic inputs. Lazy loading renderer code and packaged assets is component initialization, not a domain read.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `ui-foundations-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-foundations-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-core-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-core-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-overlays-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-overlays-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-forms-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-forms-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-feedback-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-feedback-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-navigation-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-navigation-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-layout-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-layout-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-collections-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-collections-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-content-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-content-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-ai-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-ai-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-charts-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-charts-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-kits-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-kits-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-teaching-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-teaching-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-unsafe-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-unsafe-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-verify-public-entry` (065): enforced: Import another Elements family through its public entry, such as `../../core/src/index.ts`; shared foundation definitions have explicit internal entries
- dependency-cruiser `ui-verify-dependencies` (065): enforced: Compose independent areas in the application, such as `<AppShell>{chart}</AppShell>`
- dependency-cruiser `ui-sdk-element-owner` (065): enforced: Compose Elements controls, such as `Button` from `@mechane-ai/elements`; the family owns UI SDK behavior
- dependency-cruiser `ui-tables-vendor-owner` (065): enforced: Import the Elements tables API, such as `@mechane-ai/elements/collections`, instead of its implementation dependency
- dependency-cruiser `ui-content-vendor-owner` (065): enforced: Import the Elements content API, such as `@mechane-ai/elements/content`, instead of its implementation dependency

<!-- End of the generated block. -->
