---
id: environment-startup
kind: machine
owner: mechane
governs:
  - "packages/shared/sandbox-wire/src/{startup,environment-state}.ts"
  - "packages/shared/sandbox-wire/src/{installed-computer,internal-maintenance}.ts"
  - "packages/worker/server/src/managed/installed-computer.ts"
  - "packages/worker/server/src/sandboxes/installed-drain.ts"
  - "packages/worker/sandbox/src/**"
  - "packages/worker/sandbox-store/src/{machines,processes}/**"
  - "packages/node/guest/src/**"
  - "packages/node/testing/src/**"
  - "packages/node/smoke/src/compute/**"
---

# Environment startup

Keep computer preparation bounded, inspectable and independent of its readers.

### Rules

Keep preparation in the existing Sandbox machine lifecycle. Guest status describes tool preparation and file restoration;
only Sandbox admits a ready machine. Persist the original machine identity and startup deadline before starting it.
Retries rejoin that identity and retain its budget. Bootstrap and restoration each have a phase ceiling inside the
original overall deadline; observation and small progress updates never renew either ceiling. Keep shell execution duration separate from environment preparation.
Pi remains the agent execution owner.

Bound each restore transfer pass by time and part count. Maintenance uses a two-second, 32-part slice. Foreground
admission can use the caller's remaining wait, up to five seconds and 64 parts, but retains the two-second, 32-part
slice when the wait is shorter or has elapsed. Check the deadline before each concurrent batch; an in-flight batch can
finish afterward. The caller's wait is not a hard response deadline.

After guest activation, recheck the starting machine, drain, committed generation and original startup deadline before
marking the machine ready. A retired or superseded owner cannot admit work.
Advance a starting machine for accepted pending commands through the existing Sandbox alarm. Prepare the machine and
restore its files without granting command authority. The current actor supplies authorization and credentials at dispatch.

Record stop origin on admission. Current pending work may cancel an idle stop before provider shutdown begins. Finish
any active drain checkpoint first. Persist cancellation before releasing the committed generation's exact guest freeze,
and clear the drain only after acknowledgement. Keep explicit stops and stops with an unrecorded origin authoritative.
If an idle stop fails before capture starts, the next foreground request cancels its matching pending drain on the
same machine. A live capture or outstanding file recovery retains ownership.
An explicit request joining an idle drain owns that stop. If cancellation has already reached release, retain the same
Stop receipt for the operator and replace its drain after acknowledgement without admitting a writer between drains.

Serve identity-bound guest preparation status before managed tools finish. Refuse commands during bootstrap. Record
phase changes, failures and actual transfer progress using the shared startup schemas. Bound retained steps and machine
reports. Use monotonic clocks for measured work within one invocation; UTC phase boundaries describe observations and
must not be presented as synchronized cross-process timings. Unknown durations remain unavailable.

Read the environment overview through `sandbox/src/inspection`. Its store input exposes query methods only. Keep runtime
operations outside that folder; its only runtime helper is the query-only inactive-checkpoint classifier. Inspection cannot join the execution queue, contact a guest,
renew its lease, repair a receipt or start work. Show process observations with their recorded freshness; fetch selected
process output independently. A failed optional observation cannot hide the stored environment report.

Store only validated phase names, tool names, identities, timestamps, durations, counts and fixed failure codes in startup
diagnostics. Exclude commands, output, paths, request bodies, URLs and credentials. Preserve command receipts, committed
files and recovery fences independently of diagnostic presentation. A missing terminal receipt remains uncertain.

Distinguish cold container cache selection, outbound rule registration, start submission and inactivity-lease establishment
with fixed diagnostic step names. Emit the original machine identity and each step's start and settlement. Measure elapsed
work with a monotonic clock. A pending lease call can include platform startup; its duration is not an idle timeout.
Diagnostic failures must preserve the operation's result or original error, and must not add retries or renew deadlines.

Record the workspace restoration source explicitly. A native snapshot reports zero archive parts copied; its portable
archive size is not transferred bytes. Keep cache capture failures visible as bounded metadata without treating them
as loss of a successfully committed portable checkpoint.
Record native snapshot selection, including missing, expired and incompatible caches, rejected starts and guest exits.
Retain only the latest capture's machine, generation, fixed outcome, time, duration and size. Diagnostic storage failures
cannot fail startup or retirement. A rejected snapshot clears its selected identity before any portable fallback;
fallback still requires positive native absence and retains the original startup budget.

The installed computer's `GET workspace` operation and installed drain inspection share the authenticated
`SandboxReport`. Read pending saves, stop phases and recovery state from that report. Keep an unavailable process
observation distinct from a successful empty list. Any Console presentation must use the canonical record and mechane elements.
Present startup separately from saved-file durability. Draw completed timing intervals only with recorded endpoints;
ongoing phases remain explicitly open. Preserve ready content during refresh and display failures immediately.

### Checks

Trace the workspace read through `worker/server/src/managed/installed-computer.ts` and the pending save inspection
in `worker/server/src/sandboxes/installed-drain.ts`. Check that reading alone cannot start or extend work.
Run `mise run check:fast` from the factory root. Type checking restricts inspection's store authority and shared report
shapes; `sandbox-inspection-owner` enforces its import boundary. Run the existing interrupted-command and file-restoration
scenarios against a real celld guest. While a command is held, read environment status with a bounded request and verify
its original command identity. Restart owners and confirm files, the deadline and command receipts survive.
Hold an idle drain while a command arrives, then verify the original machine can run it once after releasing the freeze.
Repeat with an explicit stop and require retirement. Use one accepted command to verify that startup advances while the
caller is absent, and that preparation alone cannot dispatch it.

Hold tool preparation in a local fixture, read its guest status before releasing it, then verify one preparation and one
command. Fail preparation and require a bounded failure code without dispatch. Inspect restoration progress and retained
failure evidence. Compare fixed cold and warm workloads separately; performance samples do not establish hosted latency.

Review container startup observations at the provider boundary. Hold a step, then settle it with success and rejection;
confirm that start and settlement share its identity. A throwing log writer must not change the returned value or error.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `sandbox-inspection-owner` (131): enforced: Read stored observations in inspection, such as `store.latestStartup()`; prepare computers through the machine owner (131)

<!-- End of the generated block. -->

## Environment preparation belongs to the existing Sandbox machine lifecycle. {#machine-startup}

Derived from this contract’s Rules and Local adaptations.
