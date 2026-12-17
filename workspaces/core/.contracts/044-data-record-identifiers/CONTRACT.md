---
id: data-record-identifiers
kind: machine
owner: mechane
governs:
  - "**/*.ts"
---

# Creation and retry identities

### Rules

Use a random UUID at creation or one already persisted by the caller. Derive only for repeatable retries, rebuilds
or equal-content identity. Use unchanged facts or persist once before the first attempt. Never derive from attempt
clocks, transient counters or fresh randomness on retry.

Give each derivation one named builder with named fields. Store each part separately on the record and read it
there. External recipients need not store parts. Validate length and characters at entry, then compare or look up
whole IDs only. Never parse IDs to recover meaning or authority.

### Checks

For each id a change creates, is it a random UUID, or does a named retry, rebuild, or content match need to produce
the same id again?
For each effect that a retry repeats, does every attempt use the same id?
For each kind of derived id, does exactly one named function build it, and does every record that holds it store its
parts in their own fields?
Search the change for splitting, substrings, pattern matches, and prefix comparisons applied to an id.

### Local adaptations

Immediately brand generated entity UUIDs (064). Lowercase product UUIDs before Durable Object selection, comparison
and receipt admission. Preserve case and bytes for archives and opaque Pi task, AI SDK tool-call, Chat message and
provider IDs. Use serializable runtime strings with branded domain wire schemas. Preserve server message and domain
IDs in browser rows. The elements package accepts opaque strings without creating records or deriving fields.

Resolve repeats by persisted source identity. Derive one receipt per stable run and native call or persist a random
ID before dispatch. Store run, call and input digest separately. Find the original receipt on retry and refuse
conflicting input. Evals retain plan basis, trial and submitted request IDs.

Before reads or admission, `runtime/src/actor/identity.ts` checks the authenticated receiving object address. In the
shared namespace derive managed addresses from validated workspace and agent. Address archives by original mech ID
and verify stored workspace independently. Persist sandbox and machine workspace and mech separately. Look up tokens
and user codes by SHA-256 because they are credentials.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `bare-random-uuid` (TD-14): enforced in phase F2
- ast-grep `object-name-outside-object-calls` (044): enforced
- ast-grep `plain-id-schema` (TD-14): enforced in phase F2
- ast-grep `plain-id-type` (TD-14): enforced in phase F2

<!-- End of the generated block. -->

## A new record, job, or effect has a stable identifier established at creation. {#creation-identity}

Derived from this contract’s Rules and Local adaptations.

## An identifier keeps the same value through a retried operation. {#retry-identity}

Derived from this contract’s Rules and Local adaptations.
