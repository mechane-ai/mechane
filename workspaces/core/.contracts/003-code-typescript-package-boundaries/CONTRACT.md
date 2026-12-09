---
name: 003-code-typescript-package-boundaries
description: "Consume TypeScript packages only through declared dependencies and explicitly exported entry points."
governs: ["**/package.json", "**/*.ts", "**/*.tsx"]
---

# Code typescript package boundaries

### Rules

Give each TypeScript application and package its own manifest that declares its name, dependencies, and supported entry points.
List supported entry points in the manifest's exports map, and treat every other file as private; see `code-ownership-and-boundaries` for importing only through public entry points.
Never re-export every folder from one package-wide barrel; `code-export-consumers` decides which symbols an entry point exports.
Add an entry point only when a consumer outside the package that `code-export-consumers` accepts needs that API.
Preserve entry-point file names and export formats that a tool requires.

Declare every package you import as a dependency of the importing package rather than relying on a transitive or hoisted install.
Depend on packages in the same repository through the package manager's workspace links, and on packages from other repositories through exact published versions.

### Checks

Inspect changed imports, exports, and dependency declarations together.
Search changed imports for package subpaths that the target package's exports map does not declare.
Confirm each new entry point has a consumer outside the package that `code-export-consumers` accepts.

### Local adaptations

Each library's exports map normally lists `./src/index.ts`. The StyleX compiler requires direct imports from the
defining module, so `@mechane-ai/elements/tokens.stylex` is imported directly from the published npm package under
contract 114.
This exception does not permit undeclared package subpaths or an index that only forwards the same definitions.
`@mechane/cli` has a `bin` and no exports, and `@mechane/server` has neither, because Wrangler loads its `main`.
Workspace members depend on each other through `workspace:*`, and on every other package through the exact version that `pnpm-lock.yaml` locks.
`@mechane/guest` has no exports: `build:guest` bundles its `main.ts` into the image folder's gitignored `guest.mjs`, which the image copies and the host launcher runs.

`@mechane-ai/elements` lives in its standalone repository (`mechane-ai/mechane-elements-factory`, public mirror
`mechane-ai/elements`) and is consumed here as an exact pinned npm dependency through its declared subpath exports.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `no-non-package-json` (ST-06): enforced: Declare the package in the importing package's manifest before importing it, such as `"effect": "catalog:"`

<!-- End of the generated block. -->

## Every TypeScript package declares its supported entry points in its manifest.

Derived from this contract’s Rules and Local adaptations.

## A package imports only dependencies declared in its own manifest.

Derived from this contract’s Rules and Local adaptations.

## Cross-package imports use the owning package’s public entry points.

Derived from this contract’s Rules and Local adaptations.
