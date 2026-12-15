---
id: ui-content-rendering
kind: boundary
owner: mechane
governs:
  - "packages/browser/console/src/**"
  - "packages/browser/console-views/src/**"
---

# UI content rendering

Display supplied text and files safely, preserving their identity, readable fallback, and bounded inspection.

### Rules

Treat Markdown, source, patches, structured values, and recorded output as data. Keep raw HTML and executable content
out of the render path. Admit links through an explicit protocol policy and make remote media loading an intentional
consumer choice. Strip terminal control behavior rather than interpreting recorded output as terminal commands.
Applications redact private values before passing them to these generic viewers.

Markdown previews use the same parser and emit inert text suitable inside another link. Rejected links retain their
visible label. Embedded Markdown shifts its heading hierarchy explicitly; it never silently adds another page title.
Keep Markdown renderer identities stable across streaming updates. Reveal only newly received prose, with immediate
text under reduced motion. Preserve completed content, selection, focused links and expanded tool details while a later reply streams.

Keep the supplied text available when a renderer is loading, unsupported, or failed. SSR and first client render must
agree on the readable fallback. A highlighting failure must not hide the source. Load renderer code, grammars, workers,
and WebAssembly through packaged assets; do not fetch them from an implicit third-party service.

Preserve source whitespace and copy the supplied text rather than rendered markup. Invalidate renderer state when
the supplied file identity, source, or explicit revision changes. Line coordinates are one-based; diff annotations
distinguish old and new sides. Report file, line, and frame selection through callbacks or application-supplied destinations.

Use UI SDK Tree for hierarchy, keyboard navigation, and selection requests. Identify rows by full path and render a
bounded window that follows keyboard focus. Reflect later paths, statuses, and application-controlled selection.
Restore folder expansion after a search. Clean up obsolete renderer work when its owning input changes or unmounts.

Bound nested or large output with visible truncation or a declared render window. Preserve the full supplied copy
value where copying is supported. A collapsed, truncated, missing, or empty value must have its own truthful state.
Use the embedded code and log variants for command details. Keep input and output separately copyable, and retain
explicit omission notices supplied by the application. Render known languages with the shared highlighter; arbitrary
stdout remains recorded text. Do not render an empty source viewer as pending command output.

Use one token-based theme bridge for vendor content, including its Shadow DOM, so light and dark match the surrounding
mechane controls. Keep vendor implementation types and worker configuration out of the public component API.

### Checks

Inspect completed and incomplete Markdown, unsafe links and HTML-like text, unsupported code, changed revisions,
empty output, and declared truncation through the public components. Confirm no supplied text executes or silently
loads remote media. Compare copied text with the supplied whitespace and line endings.

Change a mounted tree's paths, statuses, and selected item; confirm its public callbacks and visible focus agree with
the new inputs. Inspect selection and annotations on both sides of a changed diff.

Build the package and an ordinary React consumer. Confirm source remains readable before renderer initialization and
that every dynamic asset resolves from the packaged build. Inspect vendor content in both themes and a narrow layout.
Types, existing dependency checks, and this source/browser review enforce the contract; no new test runner is required.
Use the AI Chat catalog to inspect a later streaming reply beside a completed heading, including reduced motion and interrupted delivery.

### Local adaptations

`@mechane-ai/elements/content` (owned in `mechane-ai/mechane-elements-factory` / `mechane-ai/elements`) implements the
content viewers; Console and ConsoleViews supply redacted text, file identity, and protocol-safe inputs. CodeBlock infers the language from its supplied filename through Pierre when the caller supplies no language. Applications supply source text and file identity; they do not maintain another language-extension map.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Markdown, source, patches, structured values, and recorded output render as data. {#data-rendering}

Derived from this contract’s Rules and Local adaptations.
