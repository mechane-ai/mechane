---
id: installed-worker-receipts
kind: boundary
owner: mechane
governs:
  - 'src/managed/{events,installed-tool-*,work-recovery}.ts'
example: src/managed/work-recovery.ts
---

# Installed worker receipts

Check the active lease, work ID and provider before accepting an installed worker's results. Use the provider's
workspace capability to decide whether to save and replay receipts. Review a failed replay. The lease and pending loss
must remain available for recovery.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Recovery replays saved tool results for the original allocation before reporting its lease lost. {#replay-before-loss}

Derived from [developer environments](../../../../../.contracts/122-developer-environments/CONTRACT.md) and the
[sandbox vendor boundary](../../../../../.contracts/137-sandbox-vendor-boundary/CONTRACT.md).
