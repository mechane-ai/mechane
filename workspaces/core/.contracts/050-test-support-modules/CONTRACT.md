---
id: test-support-modules
kind: package
owner: mechane
governs:
  - "packages/node/smoke/src/**"
  - "packages/node/testing/src/**"
  - "packages/node/distribution/testing/**"
---

# Test support modules

Declare each test helper and fixture once, in its own file of the package's test support folder, and never copy it into another test file.

### Rules

Apply this contract to helpers and fixtures that tests, smoke checks, and test scripts use; a test file below is any file that only those checks run.
Declare one test support folder for each package, such as a `testing` folder beside the package's scripts or a `support` folder inside its tests folder.
Put each fixture server, fixture builder, and harness helper in that folder in its own file, named for its behavior, such as `start-process`, as `code-module-file-roles` requires.
Where a contract such as `code-typescript-module-boundaries` gives each folder an entry point, import every helper through the test support folder's entry point.
Declare a helper or fixture that two test files of one package use once in that folder, and import it from every file that uses it.
When tests of several packages need one helper, declare it once in a test support package that each of those packages depends on only for tests.
A helper copied into a second test file is a violation even when the copy was changed afterward, such as a process launcher that removes one fewer environment variable.
Two helpers that share a name but do different work, such as two fake providers that record different calls, are not copies and may stay in their files when each is named for its own work.
A helper or fixture that only one test file uses, such as building that file's seed records, may stay in that file.
`code-ownership-and-boundaries` keeps the test support folder out of production builds.
Enforce the copy rule with the copy detector that `code-duplicated-blocks` configures, and suppress a finding only as `code-lint-suppressions` allows.

Violation: two test files each declare `startProcess({ command })`, and only one of them removes the parent's credentials from the child's environment.
Allowed: both test files import `startProcess` through the test support folder's entry point, which re-exports it from the `start-process` file.

### Checks

Run the repository's copy detector over its test files and confirm that it reports no block copied between two files.
For each helper or fixture a change adds to a test file, does the test support folder or another test file already declare the same work under any name, including a copy with some steps changed?
For each helper a change adds to the test support folder, does it sit in its own file, named for its behavior?

### Local adaptations

`packages/node/testing/src` owns the smoke's reusable client, authentication, notification, trace, and compute
support operations. The smoke imports them through `@mechane/testing`; internal support files import their owning
modules directly. Helpers call public product endpoints and declared fixture-control interfaces, not private runtime
implementation.

`packages/node/stack/src` owns process, Postgres, external HTTP fixtures, and local compute fixture lifecycle shared
by development and smoke. Its host launcher exercises the real guest protocol without claiming an operating-system
sandbox. Default smoke uses no paid model or cloud account. Fixtures stay outside production artifacts.

`packages/node/distribution/testing` owns the artifact check invoked by the existing infrastructure check. It reads the
staged installation descriptor and canonical release ledgers. Keep this folder outside production imports and builds;
shared format schemas come through `@mechane/program` rather than a duplicate historical fixture.

A helper used by one scenario may stay beside that scenario. The cohesion adoption permits related support operations
in one module when they share one resource or behavior; a separate file for each one-line helper is not required.
Shared work still has one owner, and jscpd scans the stack, testing, and smoke packages for copied implementations.

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `tests-outside-production` (050): enforced: Import the smoke and its testing support only from each other, such as `packages/node/testing/src/cli/run-cli.ts` from `packages/node/smoke/src`

<!-- End of the generated block. -->

## A support helper used by several test files has one declaration in the owning support folder or package. {#support-owner}

Derived from this contract’s Rules and Local adaptations.

## Production modules have no dependency on test support. {#production-isolation}

Derived from this contract’s Rules and Local adaptations.
