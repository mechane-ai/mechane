---
id: code-typescript-effect-errors
kind: package
owner: mechane
governs:
  - "**/*.ts"
---

# Failure propagation and recovery

### Rules

A failure a caller or user can act on is expected. A missing requested ID fails, an empty search succeeds, and
corrupt or missing self-written data breaks an invariant. Carry distinct recoveries under stable tagged classes.
Refine only with closed members. Provide actionable fields such as branded identifiers, paths, URLs and measured
values. No free text for operation, step, issue, code, message or detail.

Propagate expected failures unchanged or wrapped until a handler decides by tag. Never discard them or return
absent, false, empty or `ok: false` substitutes. No logging and continuing. Catch-all boundaries must cover every
tag. Give each entry one defect handler that records and ends the work. Map tags to outcomes there. Route UI event
and async defects to the route error boundary explicitly.

### Checks

At the factory root run `mise -C workspaces/core run typecheck` and `mise -C workspaces/core run lint`. Check typed
configuration and rejection of forbidden errors, catches and promise forms without rejecting tagged declarations.
Trace every failure from classification and one foreign wrap through each error type to exhaustive recovery. Inspect
discards, catch-alls, defect sites and Effect runners. Decode startup, shutdown, expected and unexpected HTTP
failures through the shared client.

### Local adaptations

SC-09 applies to CLI, shared domain client and Effect programs. Use `Effect.fn.Return<A, E>`, bound generator steps
and `return yield* new Failure(...)`. Compose under 064. Wrap each throwing or rejecting foreign call once at source
via `Effect.try` (including constructors) or E6 `Effect.tryPromise`. Map the caught value to one safe `reason` from
its text, never a raw cause. Plain operations use `Result.Result`, `Result.fail` and `Result.isFailure`.

No bare runtime errors, thrown strings or objects, throw/try recovery, promise rejection or chains, or throwing
Option/Result accessors in these dialects. Allow finally-only resource release. Use async and return await,
observing even explicitly voided work (041). Defects die only at ER-06 sites with their designated library error or
an owned tagged defect. Dependency fakes may reproduce actual throws. Only the isolated Slack fixture returns
Slack’s rejection envelope. Keep registered checks and 034 suppressions.

Run Effects only at runtime entries, the browser API adapter and server protocol codecs. Workers supply the final
500 and exception handling for fetch. Executables and HTTP owners report safe correlation and category only. Use
declared `ServerFailure` families and the shared body encoder even for unexpected errors. Never expose raw provider
bodies, caught objects, database errors or credentials.

Native owners (111) may reject typed errors and use try/catch/finally for SDKs and cleanup. Use public Pi
classification and native Pi, Chat and AI SDK calls. Keep tagged Durable Object refusals at sandbox capacity and
maintenance admission. Refuse reused execution IDs with changed inputs. Recover the original receipt after a lost
response. Never retry uncertain effects under a new identity.

Browser Query and command catches may invalidate authorized copies or preserve unacknowledged commands before
rethrowing. TanStack restoration may reject corrupt rows synchronously by protocol schema. Public conversation
callbacks may retain authorized history and show retry state. Never synthesize an empty conversation or implicitly
publish private model output.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- oxlint `no-throw-literal` (ER-04): enforced in phase F3, `"error"`
- oxlint `preserve-caught-error` (ER-04): enforced in phase F3, `"error"`
- oxlint `unicorn/throw-new-error` (ER-04): enforced in phase F3, `"off"`
- ast-grep `untagged-errors-typescript` (ER-04): enforced in phase F3
- ast-grep `catch-handlers-typescript` (ER-04): enforced in phase F3
- ast-grep `promise-chains-typescript` (ER-04): enforced in phase F3
- oxlint's restricted members (ER-05): enforced in phase A: `Effect.ignore`, `Effect.option`, `Effect.result`, `Effect.either`, `Effect.orElse`, `Effect.orElseSucceed`, `Effect.orElseFail`, `Effect.catchCause`
- oxlint's restricted members (ER-06): enforced in phase F3: `Option.getOrThrowWith`
- ast-grep `defect-sites` (ER-06): enforced in phase F3
- ast-grep `catch-tags` (ER-07): enforced in phase D
- oxlint's restricted members (ER-07): enforced in phase D: `Effect.catchTag`, `Effect.catchIf`, `Effect.catchFilter`, `Effect.catchSome`, `Effect.match`
- ast-grep `catch-all-outside-boundary` (ER-08): enforced in phase F3
- oxlint's restricted members (EF-01): enforced in phase F3: `Effect.gen`, `Effect.fnUntraced`
- oxlint's restricted members (EF-02): enforced in phase F3: `Effect.map`, `Effect.flatMap`, `Effect.andThen`, `Effect.tap`, `Effect.as`, `Effect.asVoid`, `Effect.asSome`, `Effect.zip`, `Effect.zipWith`, `Effect.suspend`, `Effect.flatten`
- oxlint's restricted members (EF-02): enforced in phase F3: `Effect.filterOrFail`
- ast-grep `effect-fn-return-type` (EF-01): enforced in phase C1
- ast-grep `effect-function-form` (EF-01): enforced in phase F3
- ast-grep `effect-import-form` (EF-02): enforced in phase C1
- ast-grep `effect-run-at-entry` (EF-12): enforced
- ast-grep `error-free-text` (ER-02): enforced in phase F2
- ast-grep `no-ok-false` (ER-04): enforced
- ast-grep `tagged-error-cause` (ER-01): enforced
- ast-grep `try-promise-shape` (EF-06): enforced in phase F3

<!-- End of the generated block. -->

## Expected failures remain explicit to callers that can act on them. {#explicit-failures}

Derived from this contract’s Rules and Local adaptations.
