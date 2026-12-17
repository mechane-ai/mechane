---
id: data-and-apis
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Authoritative facts and API outcomes

### Rules

Persist each authoritative fact once. Define consistency for derived summaries and caches. Preserve units, IDs and
source revisions throughout. Model distinct outcomes explicitly without contradictory flags. Never infer success
from provider evidence. Separate missing evidence, unavailable providers, incomplete coverage and empty success.
Never substitute zero for errors or unknowns.

Validate at each trust boundary and use the domain representation internally. Confine provider and storage formats
to adapters unless they are the intended API. Use declared service interfaces, never another service’s tables. Pass
minimal inputs. Review actual callers and remove obsolete parameters, conversions and options. Fix representations
directly without compensating flags or wrappers.

### Checks

Follow one representative input through execution and output.
Can two fields disagree about the same fact?
Can the type express an impossible outcome, or can an unavailable provider or incomplete coverage produce an empty
success?
Does a caller repeat validation, reinterpret an error, or repair a result?
Check serialization and all affected callers when changing a representation.
Use types for structural guarantees and focused tests for conversions and behavior.

### Local adaptations

`wireKey` derives snake_case JSON. Use integer `_micros`, RFC 3339 wire times and stored epoch `_ms`. Errors carry
family, code, deployment message and specific fields through CLI and shared client. Decode expected codes as
`OperationFailed`, others as `UnknownFailure` by family. Include operation-specific errors, `ACCESS_FAILURES` by
access and `ROUTE_FAILURES`. Type Worker admission accordingly. Release reads combine `RELEASE_FAILURES` and route
failures.

Page growing lists oldest first in recorded order with opaque server page size, `after` last ID and `has_more`.
Foreign or absent list IDs give `RequestInvalid`. Return bounded memories and workspaces whole. Mech events use
sequence cursors from zero. Beyond the log, wait for the next event.

Allowance and cap exhaustion produce `allowance_exhausted`. Cancellation yields `canceled`. Return `TurnEnded`
conflict for an already completed turn and replay the first cancellation on repeats. Sum token-rate products in
BigInt and round up once on division. Derive traces only from stored facts.

Derive eval verdicts from saved records. Preserve `graded` with grade, `no_grade` with issue and `unanswered`. Count
only settled dispatches of saved turns in `charged_micros`. Unsaved turns mean unavailable.

Stores return tagged outcomes. Use Option for domain absence, including public history. Keep optional-property,
nullable-type, schema nullability, nullish access/default and comparison restrictions with dependency generic
exceptions. Reject undefined returns and defaults. Preserve outbound `then` first-handler `() => undefined` and
configured argument and arrow exceptions.

Apply native 111 and browser 113 optional forms only in their lanes, including Wrangler deployment fields. Preserve
exact transport nulls in `shared/protocol/src/import/schemas.ts` for source digest and import fingerprint. Validate
real IDs, full text and existing batch bound. Only the private service inventory in
`operations/environment/sandbox-owner.schemas.ts` retains its native terminal null cursor.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `unicorn/no-useless-undefined` (TD-18): enforced in phase D, `["error",{"checkArguments":false,"checkArrowFunctionBody":false}]`
- ast-grep `nullable-type` (TD-18): enforced in phase F2
- ast-grep `store-boolean-answer` (TD-17): enforced in phase F2

<!-- End of the generated block. -->

## Stores persist authoritative facts and derive dependent values. {#authoritative-facts}

Derived from this contract’s Rules and Local adaptations.
