---
id: code-module-file-roles
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Code module file roles

Keep each module cohesive and expose only the operations its callers need.

### Rules

Give each module one resource, invariant, or independent behavior. Keep its related operations, schemas, types, constants, and private helpers together when that makes the behavior easier to follow.
Export only what actual callers use. Related operations may share one module; do not split a file solely to reduce its line count or number of exports.
Keep a shared concept with its owner. Adding a caller does not change that ownership or require moving declarations into a role file.
Use a dedicated types, constants, schemas, or errors file when those declarations form a useful shared boundary. A file named types holds only types; a file named constants holds only constants and derived types.
Keep migrations in their declared migration files. Preserve the public entry points, SQL ownership, and runtime boundaries established by the owning contracts.
Name a concept module for its concept; name an operation module for its operation. Keep executable entry points in main.ts.

### Checks

Trace one affected behavior from its public operation through its state changes and recovery. Can the reader understand it without following trivial forwarding helpers?
For each extraction, identify the independent concept, real reuse, or boundary it creates. For each consolidation, confirm the same authority and transaction boundaries remain visible.
Run the compiler, import-boundary checks, and stored-format checks. Review module cohesion directly; file and export counts are not correctness checks.

### Local adaptations

Keep the November 2, 2026 cohesion decision. Existing special-purpose files remain valid. A change in caller
count alone never requires moving declarations.

`code-module-file-roles#concept-cohesion` authorizes the `core-production-size` ratchet in the repository's
`.contracts/decisions.yaml` for production files and functions in `workspaces/core` only. Tenet allows 300 lines
per new file and 50 per new function. For existing code, the limit is the greater of that threshold and the
smaller of the seed and comparison sizes. Excess within the limit is advisory. Once reduced, it cannot grow back.
Run `TENET_BASE=origin/main mise run contracts:ceilings` from the repository root. Review cohesion separately.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `declaration-file-role` (ST-20): enforced
- ast-grep `types-file-role` (ST-20): enforced

<!-- End of the generated block. -->

## A module keeps the operations and helpers of one coherent concept together. {#concept-cohesion}

Derived from this contract’s Rules and Local adaptations.
