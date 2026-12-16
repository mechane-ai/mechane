---
id: consent-acknowledgements
kind: boundary
owner: mechane
governs:
  - 'src/{console-data,exo-imports,sharing-commands}.ts'
example: src/exo-imports.ts
---

# Consent acknowledgements

Check the registered redirect before navigating and the installed source ID before marking an import complete. Review
both callers with a successful response for a different destination or source. Neither may advance consent.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## A mismatched acknowledgement returns a failed result to the consent screen. {#resource-mismatch}

Derived from the command acknowledgement requirement in
[Console boundaries](../../../../../.contracts/113-console-boundaries/CONTRACT.md).
