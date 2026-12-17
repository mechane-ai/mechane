---
id: code-diagnostic-messages
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Diagnostics

### Rules

For human errors, refusals, warnings, progress and raised messages, name the operation and relevant input. End
without a period. Join clauses with a colon or semicolon. Add an imperative remedy after a semicolon where
actionable. Preserve safe cause text once in the printed chain or append it unquoted after a colon. Apply 024
redaction. Leave exported telemetry to its schema.

The output module alone prefixes each CLI line once with the program name and colon. Keep the composed line
unquoted. Apply 034 to suppressions.

### Checks

Read diagnostics in output context for operation, input, single prefix, safe cause, remedy and trailing punctuation.
Review capitalized openings, proper names, identifiers and interpolated quoting against the staged conventions
below.

### Local adaptations

Use prefixes `mechane: `, `mechane guest: `, `dev: `, `release: `, `deploy: `, `smoke: ` and `checks: `. Judge
native SDK message fields by use. Model, tool or user-facing prose need not be diagnostic.

The v11 lowercase and quoting rules remain deferred at 94f2d0f. Leave assets unloaded until tagged fields and
failure lines are mapped. They preserve proper nouns, identifiers, leading values and external messages, lowercase
other openings and escape interpolations as string literals including numbers, converting bigint to text first. They
exclude cause prose and hand-written quotes.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## A diagnostic identifies the operation and the relevant failure or refusal. {#failure-context}

Derived from this contract’s Rules and Local adaptations.
