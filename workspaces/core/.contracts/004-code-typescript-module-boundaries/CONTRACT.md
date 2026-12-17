---
id: code-typescript-module-boundaries
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
  - "**/*.tsx"
---

# Module boundaries

### Rules

Keep the resolved source graph acyclic across static, type-only and dynamic imports, re-exports and other loading
forms. Moving a cycle to a type import preserves the edge. Move shared declarations to their real owner under 008.
Share cross-folder behavior through a named owner and keep server code out of browser entries.

Use explicit named exports with outside production consumers. Test support may export for tests alone. Preserve
tool-required formats and the public library consumer policy in 006. No default, wildcard or namespace exports
otherwise. Resolve all edges to files, including relative imports and aliases. Follow 034 for suppressions.

### Checks

From the factory root run `mise -C workspaces/core run checks`. Confirm error severity in every source folder for
cycles (including type, re-export and dynamic edges), unresolved imports and package entry bypasses. Include every
alias-defining tsconfig. Trace moved consumers through the proper boundary and review shared ownership, forwarding
and each export’s real users.

### Local adaptations

ST-09 gives only libraries manifest entries, normally `src/index.ts`. Within a package, import the declaring file
directly across folders and roots, including scripts. Never use internal barrels or the package’s own entry. Tests
and examples may exercise the consumer API. Keep public entries between manifest-exported subpath modules, including
UI layouts using controls. Contract 114 allows the compiler-required StyleX token definition target alone.

The boundaries check uses `.dependency-cruiser.cjs` and retains type edges through SWC. No tsconfig declares
`paths`. Leave the shipped `eslint-plugin-boundaries` configuration unloaded. It rejects declaring-file imports and
misses dynamic, import-type, import-equals, require and dot-file cases. The cruise enforces the applicable
boundaries. Default knip checks the smoke-only testing entry (ST-11).

`mise run fix` rewrites internal barrel imports and removes those indexes. Dry runs reject pending changes. This
import-only normalization includes live-release-only folders (TS-07). Prove it by fingerprint or, for bundle
reordering, identical unminified module bodies. Retain the 94f2d0f graph and package limits. The v11 distinct-import
cap awaits registry rollout.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

The generated configurations carry `cruiserOptions`, `cruiserNotes`.
- dependency-cruiser `no-circular` (ST-07): enforced: Break the cycle by moving what both files share into a file of its own, such as `session/types.ts`; type-only and dynamic imports count as edges
- dependency-cruiser `not-to-unresolvable` (004): enforced: Import a file that exists or a declared package, such as `./store.ts` or `effect`
- normalizer `barrels` (ST-09): enforced in phase D

<!-- End of the generated block. -->

## Cross-folder imports use the folder's declared entry point. {#folder-entry}

Derived from this contract’s Rules and Local adaptations.

## TypeScript module dependencies are acyclic. {#module-dag}

Derived from this contract’s Rules and Local adaptations.
