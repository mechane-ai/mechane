---
id: test-scenario-functions
kind: package
owner: mechane
governs:
  - "packages/node/smoke/src/**"
  - "packages/node/testing/src/**"
---

# Test scenario functions

Give each scenario of an end-to-end check its own function named for the one guarantee it protects, and name every reported check without a sequence marker.

### Rules

Apply this contract to every end-to-end and smoke check and to the main function that runs it, including a check that reports its result only through failed assertions and its exit status.
`test-curation` keeps distinct concerns in separate cases; this contract gives each of those cases its own function and name.
Give each scenario its own function named for the one guarantee it protects, such as `replayedOrderCreatesNoSecondInvoice`.
A scenario function is an independent operation even when the main function is its only caller.
Limit the main function to starting the shared environment, running each scenario function, stopping the environment, and mapping the scenarios' outcome to an exit status, and keep every request and assertion out of it.
Run two scenarios concurrently only when neither one writes state in the shared environment that the other reads or writes, such as a record, a counter, a queue, or the set of records a listing returns.
Name each reported check and test case for its guarantee alone, and never prefix it with a sequence letter, number, or step marker, such as `(a)`, `3.`, or `step 2:`.
In every test file, end-to-end or not, whose runner declares suites by a call, put every case and hook in one top-level suite, such as `describe('order export', ...)`.
Enforce the naming rule with the repository's lint over every check and test case name, and suppress a finding only as `code-lint-suppressions` allows.

Violation: a check is reported as `(c) a replayed order returns the same invoice`.
Violation: one scenario function, `exportAndCancel({ stack })`, checks the export listing and also cancellation.
Allowed: `main` runs `replayedOrderReturnsSameInvoice({ stack })`, which reports one check named `a replayed order returns the same invoice`.

### Checks

Run the repository's lint and this contract's `assets/` configuration from the repository root, and confirm that they report sequence markers in check and test case names.
Confirm that the same run reports a case or hook outside a top-level suite and a second top-level suite.
For each scenario function a change adds or grows, which one guarantee does it protect, and does its name state that guarantee?
Does the main function do any work besides starting the shared environment, running each scenario function, stopping the environment, and mapping the scenarios' outcome to an exit status?
For each pair of scenarios a change runs concurrently, does either one write state in the shared environment that the other reads or writes?

### Local adaptations

`packages/node/smoke/src/catalog.ts` lists each scenario function with its guarantee and regression. The one native
Promise-based smoke entry starts the shared stack, runs the catalog, stops the stack in `finally`, and lets its entry
boundary report failure. Requests and assertions belong to scenario functions and their focused support operations.

Scenarios use the compiled Worker on celld, verified TLS Postgres, real Docker guests, and external HTTP fixtures.
They run sequentially while they
share service state, provider counters, or restart the same process. Each case isolates the principals and records it
owns. Restart checks preserve the tested durable state and remove only their temporary settings and processes.
Credential scans inspect the state and logs produced by preceding work. A passing local compute fixture does not
claim hosted container isolation or live-provider delivery.

ast-grep `check-name-sequence-marker` rejects sequence markers in check names and catalog guarantees. The shipped
Jest/Vitest suite-call rules stay unloaded because the smoke uses neither runner; the named scenario catalog is its
single organizing surface. Keep each catalog entry focused on one critical externally observable guarantee.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- ast-grep `check-name-sequence-marker` (TS-03): enforced

<!-- End of the generated block. -->

## Each scenario has one function named for the guarantee it exercises. {#scenario-guarantee}

Derived from this contract’s Rules and Local adaptations.

## Concurrent scenarios are independent of each other's shared-state writes. {#concurrent-isolation}

Derived from this contract’s Rules and Local adaptations.

## Runtime requests and assertions belong to scenario functions. {#scenario-requests}

Derived from this contract’s Rules and Local adaptations.
