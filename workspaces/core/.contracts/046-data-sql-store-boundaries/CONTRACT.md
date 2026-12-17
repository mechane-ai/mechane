---
id: data-sql-store-boundaries
kind: boundary
owner: mechane
governs:
  - "packages/worker/{*-store,store,agent-slot}/**"
  - "packages/worker/runtime/src/{managed,actor}/**"
  - "packages/worker/sandbox/testing/**"
  - "packages/browser/console-cache/**"
  - "packages/node/stack/**"
  - "lint/{migrations,wire}.json"
---

# SQL implementations and transactions

### Rules

Follow 045 throughout the workspace. Write each statement once in one store function. Even a guard-only variation is
duplication. Keep immutable copies inside individual migration steps. Multiple statements in one function must
implement one change. Bind values to a single whole literal. Never interpolate identifiers, concatenate trusted
fragments or accept query text from callers.

Expose typed operations and a transaction runner so the operation owner chooses atomic boundaries without receiving
a database client. Keep control changes such as usage reservation or outbox commitment in one PostgreSQL
transaction. Commit notification admission with native submission in one Harness transaction. Cross-store delivery
uses immutable identities and durable retries without claiming cross-database atomicity.

### Checks

Run `mise -C workspaces/core run lint` and `mise -C workspaces/core run checks` from the factory root. Match store,
runner and migration paths to the registry. Inspect PostgreSQL and SQLite calls, guard-only duplicates, assembled
SQL, client exposure, multi-statement cohesion and transaction boundaries. Exercise repeated session erasure with a
live neighbor and verify all its context survives. Follow 034 for suppressions.

### Local adaptations

Only `packages/worker/authority-store/src/store/` owns pg clients. Keep context private to authority, managed and
control stores. `control-store/src/store/database.ts` and `authority-store/src/store/grants.ts` may run named whole
migration statements and previously released adapter schemas. Bind the role as a value and quote it as an identifier
inside the fixed database function. Sandbox SQLite belongs to `sandbox-store`. The shared `store` runner executes
supplied migration steps and maintains its own version table.

Pass Durable Object storage to Pi’s public constructor. Use public Harness transactions, never copied private SQL or
schemas. Chat integrations cannot become alternate agent or authority stores. In
`runtime/src/managed/store/session-meta.ts`, erase only the dedicated session object after closing its harness and
retain its erased tombstone. No caller-selected namespaces, prefixes or table names. Never clear shared storage. Any
historical namespace cleanup must derive the exact prefix from the session ID, enumerate whole matches, validate and
quote identifiers and drop only those tables atomically.

Console cache `src/store/storage.ts` may forward TanStack SQL and bindings unchanged for generation validity and
deadlines. Preserve native transaction order. No application SQL, second queue or Worker protocol.

Local stack bootstrap may create its restricted role through fixed psql setup. Only the disposable
`stack/src/fixtures/store/conversation-import.ts` fixture may seed and prepare historical upgrades from typed
identities. Neither exposes query APIs. Verify through the compiled production migrator and authenticated HTTP
reads. Sandbox retirement’s `testing/store/sqlite-store.ts` forwards whole store SQL and bindings through Node
SQLite and exports only the typed store and close operation.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `postgres-store-owner` (DO-06): enforced: Keep PostgreSQL clients in the store owner, such as `authority-store/src/store/postgres.ts`
- dependency-cruiser `postgres-context-private` (DO-06): enforced: Keep transaction clients private to the store, such as `runInTransaction` for its callers
- ast-grep `sql-client-outside-store` (DO-06): enforced
- ast-grep `sql-statement-not-literal` (DO-06): enforced
- ast-grep `sql-text-outside-store` (DO-06): enforced
- ast-grep `store-handle-exposed` (DO-06): enforced
- ast-grep `records-type-inferred` (TD-04): enforced in phase F2

<!-- End of the generated block. -->

## SQL stays in the store that owns the persisted data. {#store-sql}

Derived from this contract’s Rules and Local adaptations.
