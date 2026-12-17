---
id: code-shared-definitions
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Shared definitions

### Rules

When modules must agree on a pattern, bound, key derivation or layout, declare it once with the concept owner.
Import through the appropriate boundary, including published dependencies. Build narrower or composite definitions
from that source. Never repeat literals or schema constraints by hand. Treat comments claiming another module is
mirrored as evidence of copying.

Distinguish independently changing coincidences from real sharing. Keep immutable literals in migrations and frozen
historical readers (047). Apply 014 to sets, 037 to utilities, 044 to derived identities and 035 to duplicate
blocks. Respect ownership of unpublished external copies.

### Checks

Run `mise -C workspaces/core run checks` at the factory root. Verify rejection of a repeated pattern in two non-test
files. Search modules and dependencies for existing definitions. Confirm claimed independent or frozen values really
qualify and no suppression bypasses review.

### Local adaptations

In review reject duplicate regular expression literals at or above `patternChars` outside `testRoots`.
Only declared generated, build or copied third-party outputs may be excluded. No generated source or suppression
allowance applies here.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

Values: `patternChars` 12; `testRoots` `packages/node/smoke/src`, `packages/node/testing/src`.

<!-- End of the generated block. -->

## Modules that must agree on a definition consume it from one owner. {#definition-owner}

Derived from this contract’s Rules and Local adaptations.
