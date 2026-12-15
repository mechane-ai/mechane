---
id: code-function-size
kind: function
owner: mechane
governs:
  - "**/*.ts"
  - ".oxlintrc.json"
---

# Code function size

Keep decisions, state changes, effects, and recovery understandable together.

### Rules

Keep each operation's decisions, state changes, effects, and failure paths readable in sequence.
Extract a helper when it names an independent concept, removes real duplication, or isolates a useful operation. Keep related branches together when extraction would obscure their shared invariant.
Use function size, nesting, and complexity as review signals. They do not impose extraction quotas or a mandatory shape for every switch case or callback.
Keep migration callbacks self-contained and immutable once deployed. A migration file holds its imports and migration steps, so helpers cannot silently change a locked migration.

### Checks

Trace the changed operation, including interruption and failure. Does extraction reduce the context needed to explain it?
Inspect complex branches and nested callbacks for a clearer sequence, without moving the same complexity behind forwarding helpers.
Run migration-lock and migration-file checks. Review readability directly rather than treating a line count as evidence.

### Local adaptations

Keep the November 2, 2026 cohesion decision, including existing special-purpose files and stable ownership
when caller counts change. [Contract 008](../008-code-module-file-roles/CONTRACT.md#concept-cohesion) governs
the shared production size ratchet. Check changed functions against that allowance and review the whole operation
for readability. Keep deployed migrations immutable even when Tenet reports existing debt.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `migrations-statements` (ST-22): enforced in phase B

<!-- End of the generated block. -->

## An operation presents its decisions, effects, and failure paths in readable sequence. {#operation-sequence}

Derived from this contract’s Rules and Local adaptations.
