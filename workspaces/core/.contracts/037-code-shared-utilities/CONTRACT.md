---
id: code-shared-utilities
kind: package
owner: mechane
governs:
  - "**/*.ts"
  - "**/*.tsx"
---

# Shared utilities

### Rules

Use the declared library first. When it lacks a domain-independent behavior, put that function alone in its
behavior-named file under the application’s one shared utilities owner, even for one consumer. Make helpers
available across application packages. Keep test-only helpers in 050 support.

Pass domain values explicitly. Code depending on domain types, constants or policy stays with its owner. Private
input/result types alone do not make a utility domain-specific. Inline callbacks belong to their call.

### Checks

For each function a change adds outside the utilities module, does its body depend on its module's domain, or is it
a utility in the wrong place?
For each utility a change adds, does the declared utility library already provide it?
Does the change add a module of domain-free functions, under any name, other than the declared utilities module?

### Local adaptations

Use Effect Array, Record, Option and Schema, then the public `@mechane/utilities` entry. Plain browser presentation
may enumerate objects using native keys, values, entries or fromEntries without Effect. Keep Effect Record in
shared, Worker and Node lanes. No duplicate utility modules.

`@mechane/program` owns scoped child startup and successful exit (`startProcess`, `finishedProcess`), failure
subjects (`stepLine`), signal interruption for dev, smoke and guest (`interruptOnSignal`) and message-table outcome
mapping (`reportExit`). Its files folder owns `replaceFile` for login, updates and reports, write-once `createFile`
for eval records, `readOptionalFile` for login and eval absence, and `sha256Hex`. Write via fresh adjacent files.
Eval `failOnInterrupt` stops on the first Ctrl-C.

Keep `hashAuthToken` with runtime auth operations. Control store composes credential operations through the
PostgreSQL owners in 045.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint's restricted members (TD-25): enforced in phase F2: `Object.keys`, `Object.values`, `Object.entries`, `Object.fromEntries`

<!-- End of the generated block. -->

## A shared utility has a domain-independent contract and one owner. {#utility-owner}

Derived from this contract’s Rules and Local adaptations.
