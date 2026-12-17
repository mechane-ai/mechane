---
id: data-store-ownership
kind: boundary
owner: mechane
governs:
  - "**/*.ts"
---

# Durable data and SQL ownership

### Rules

Each durable fact has one owner. Product data written and later read, even by another process, belongs in a
path-identified store module. Read-only inputs, tests, fixtures and smoke are outside this product ownership rule.
Receive configurable roots from settings (038). Only the store names tables, opens stored files, queries data and
accesses keys. Declare each stored file, directory or key name once as a constant. Parse each record kind in one
store function. Reports, audits, comparisons and diagnostics use record APIs.

Name public methods for records or transitions. Only private operations and the exported transaction runner may use
storage-operation names. Never expose pools, clients, arbitrary SQL, tables or caller-selected identifiers. Even
handlers, jobs, workflow drivers and database-holding objects cannot execute SQL. Only the composition owner may
construct and close the client. It or the holding object can inject it into the store.

Keep SQL text and calls within declared stores and migrations. Ban fragments, assembled statements and
caller-supplied SQL everywhere. Apply 046’s complete statement, binding, transaction and isolation requirements to
every new SQL owner and extend its scope before introducing one. Only the specific runner, bootstrap, forwarding and
fixture exceptions there apply.

### Checks

Run `mise run check:static` from the factory root. Confirm stored-name, key access, SQL, client exposure and query
restrictions still reject unrelated callers across lanes, including a new utility. Trace every record’s parser,
writers and external readers. Check public operation names and transaction ownership. Register product names, review
each declared store path and apply 034 to suppressions.

### Local adaptations

Under `packages/worker`, `authority-store` owns pg, transaction context, identity, membership, grants, encrypted
credentials, workspace authority and spend. `managed-store` owns managed definitions, allocations, sessions, leases
and catalog data. `control-store` composes operations and ordered migrations. Preserve capacity, control delivery,
derived summaries and historical import sources. Summaries cannot schedule, cancel or recover execution.

Each actor owns its Pi Harness. Pi owns tasks, conversation, compaction and recovery. Application documents own
immutable admission, native evidence, wake IDs, effect correlation and import cursors. Use public transactions.
Notes and plans belong in durable home. Retirement preserves history.

`sandbox-store` owns compute receipts, file generations, durable evidence receipts and the private object chunk
ledger. Providers own machine lifecycle. The Node browser store alone handles request receipts, staging and
recording metadata under the private guest root. Commit verified immutable bytes before staging cleanup. Cleanup
failure cannot hide ready evidence.

CLI login and eval stores retain private files. Console cache store owns files and generations under 119. TanStack
owns internal tables. Smoke support may inspect stored records to prove consequential invariants.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `storage-call-outside-store` (DO-06): enforced
- ast-grep `stored-name-outside-store` (DO-06): enforced
- ast-grep `browser-stored-name-outside-store` (DO-06): enforced

<!-- End of the generated block. -->

## Each durable fact has one read and write owner. {#durable-owner}

Derived from this contract’s Rules and Local adaptations.
