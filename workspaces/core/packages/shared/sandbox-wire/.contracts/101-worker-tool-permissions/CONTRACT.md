---
id: worker-tool-permissions
kind: function
owner: mechane
governs:
  - 'src/managed-worker-tools.ts'
example: src/managed-worker-tools.ts
---

# Worker tool permissions

Resolve each override against its toolset defaults. Check that an explicit disabled setting survives an enabled default
and that an omitted permission policy retains the inherited policy.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## A direct wake requires dedicated Bash access without an approval prompt. {#dedicated-bash}

Derived from [execution access](../../../../../.contracts/120-execution-access/CONTRACT.md).
