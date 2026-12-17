---
id: code-blank-lines
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Blank lines

### Rules

Separate logical phases with one blank line. Leave one on both sides of control flow, returns, throws, standalone
calls (including optional calls, `new`, `void` and `await`), and multiline declarations, assignments and
expressions. Skip block edges. Include single-statement bodies. Keep alternatives, catch, finally and cases
together. Place leading comments directly above their statements with spacing above the comments.

Adjacent calls and overloads through implementation need no intervening blank. Break, continue, one-line
assignments, imports, re-exports and export lists require only neighboring spacing. Honor larger required formatter
spacing.

### Checks

From the factory root run `mise run fix`, `mise -C workspaces/core run lint` and `mise -C workspaces/core run
checks`. Inspect each added or moved statement on both sides, including multiline forms, block edges and adjacent
calls. Review phase separation manually.

### Local adaptations

EF-24 counts `yield*` as a call even beside another call. A blank after a typed callback const preserves SC-03
adjacency. Review spacing after formatting. Oxfmt preserves these lines. The custom normalizer and its dry run
are retired under factory contract 010. Leave the shipped padding configuration unloaded because it requires the declined Stylistic
JavaScript plugin (§5.2).

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Blank lines mark the logical phases of a block within the declared formatting rules. {#logical-phases}

Derived from this contract’s Rules and Local adaptations.
