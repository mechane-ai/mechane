---
id: code-exhaustive-branches
kind: function
owner: mechane
governs:
  - "**/*.ts"
---

# Exhaustive branches

### Rules

Replace successive equality tests on the same value with a strict-equality switch wherever cases preserve behavior,
even for open sets. OR comparisons constitute one test. A conjunction does not.

Name every owned closed-set member, grouping equal results. No defaults, wildcards or fallback branches, even after
complete coverage or for one remaining member. A single-member pattern with fallback is a wildcard. A declared
subset lookup of at least two members may have an alternative. Type exhaustive tables to require every key.

Handle all other open values with a default. External sets alone may use wildcards with 034 suppressions naming the
set. Keep short switches legal and disable forced defaults and final alternatives on closed sets.

### Checks

Run `mise -C workspaces/core run lint` from the factory root. Check typed configuration for skipped files, missing
members, wildcard coverage and redundant defaults. Inspect unreported equality chains, guards, pattern fallbacks and
final alternatives for newly added members. Check subset lookups and external-set suppression reasons.

### Local adaptations

Use `Match.valueTags` or `Effect.catchTags` with compiler-checked keys. Keep restrictions on Match value, type, tag,
tags, when and orElse. Use one statement without block braces per case. Require defaults only for non-unions and
disable both exhaustive-default allowances. Review exhaustiveness wherever typed lint is unavailable (010).

Contract 012’s `no-else-return` and `no-lonely-if` cover chains. Review sequential guards, retaining wide unions
such as oxc expression kinds when an exhaustive switch exceeds `functionLines`. No external wildcard is currently
needed. Leave the shipped prefer-switch file unloaded (§5.2, EF-14). It needs a declined plugin, detects only
chains, disables 16 typed checks and permits redundant defaults.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `typescript/switch-exhaustiveness-check` (EF-14): enforced, `["error",{"allowDefaultCaseForExhaustiveSwitch":false,"considerDefaultExhaustiveForUnions":false,"requireDefaultForNonUnion":true}]`
- oxlint `unicorn/switch-case-braces` (ST-27): enforced in phase D, `["error","avoid"]`
- oxlint's restricted members (EF-14): enforced in phase D: `Match.value`, `Match.type`, `Match.tag`, `Match.tags`, `Match.when`, `Match.orElse`

<!-- End of the generated block. -->

## Equality cases on the same value use a switch. {#equality-switch}

Derived from this contract’s Rules and Local adaptations.
