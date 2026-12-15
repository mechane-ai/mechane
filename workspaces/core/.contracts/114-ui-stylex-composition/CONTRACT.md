---
id: ui-stylex-composition
kind: package
owner: mechane
governs:
  - "packages/browser/console/vite.config.ts"
  - "packages/browser/console/.storybook/**"
  - "packages/browser/console/src/**"
  - "packages/browser/console-views/src/**"
---

# UI stylex composition

Use the published stylesheet and preserve control composition in the Console and Storybook.

### Rules

The Console and Storybook each import `@mechane-ai/elements/styles.css` once at their document entry.
The package compiles its own StyleX. Use its named variants and surface slots for layout and appearance.
Keep application CSS, token imports, style overrides and consumer-side compilation out of both builds.

Preserve composed refs, accessible attributes, events and positioning props supplied by a trigger.
The same control must work directly and through another control's render prop.

### Checks

Build the application and Storybook. Inspect the light and dark themes, including a portaled control.
Check keyboard activation, accessible names, menu positioning and focus return at desktop and phone widths.
Run `mise run check:ui` to check both consumer packages against their pinned release.

### Local adaptations

The Console and its view library share one elements runtime. Resolve the same package instance in both
Vite builds so surfaces, page titles and navigation controls reach the shell that registered them.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## The Console and Storybook each load one published elements stylesheet and share one runtime within each document. {#stylesheet-runtime}

Derived from this contract’s Rules and Local adaptations.
