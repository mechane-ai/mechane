---
id: browser-evidence
kind: boundary
owner: mechane
governs:
  - "packages/shared/records/src/evidence*.ts"
  - "packages/shared/protocol/src/operations/evidence/**"
  - "packages/shared/sandbox-wire/src/installed-computer.ts"
  - "packages/worker/sandbox-store/src/evidence/**"
  - "packages/worker/sandbox/src/evidence/**"
  - "packages/worker/sandbox/src/service/**"
  - "packages/worker/runtime/src/tools/**"
  - "packages/worker/managed-store/src/store/managed/evidence-store.ts"
  - "packages/worker/server/src/**"
  - "packages/node/browser/src/browser-{artifacts,recording,provenance}.ts"
  - "packages/node/browser/src/store/**"
  - "packages/browser/console-data/src/**"
  - "packages/browser/console-views/src/{managed/evidence,evidence-capture}.tsx"
  - "packages/browser/console/src/{console-route,navigation,router}.tsx"
  - "packages/browser/console/src/screens/managed-evidence.tsx"
  - "packages/browser/console/src/session-evidence-read.ts"
  - "packages/browser/console/src/routes/*evidence*.tsx"
---

# Browser evidence

Preserve browser captures as private, authenticated artifacts with truthful provenance and explicit persistence outcomes.

### Rules

Bind each capture to its admitted workspace, agent and session. For installed sessions the sandbox's `mechId`
identifies the owner derived from workspace, environment and session. Preserve the original run, tool call,
work generation and capture identity. Record pending intent before capture. A repeated identity rejoins its
existing outcome and never silently captures a changed page.
Keep pending, ready, and failed states distinct. Claim saved evidence only after the expected bytes and digest are
validated in durable storage.
Give the installed worker a reviewer URL on a ready native capture and subsequent artifact lookup. Build it from the
installation’s public origin and the workspace, agent, and session admitted by the current lease. Preserve the original
capture action and work generation when a later work item finishes a recording. Keep session evidence links usable
after the worker and machine are gone. Authorize each viewer request against the session’s actual workspace and agent.
Treat an immutable media-integrity mismatch as a terminal failure. Distinguish it from a retryable storage transport
failure; retrying the same fixed bytes cannot repair their digest.
Commit ready state before releasing staging objects. A staging-cleanup failure cannot make verified media unavailable.
Retain bounded cleanup receipts, log the artifact identity without credentials, and retry on replay or authorized
metadata access. Cleanup must never delete the committed evidence object.

Keep explicit captures in private R2 objects under evidence ownership, separate from workspace generations. Ordinary
observations return transient previews and do not consume durable evidence capacity. Preserve ready
artifacts across machine replacement and workspace-generation cleanup. Bound individual artifacts and accumulation.
Keep object keys and authentication material out of model-visible links. Forks do not copy evidence ownership or active
capture state.

Check current workspace membership on every metadata and media read. Resolve the artifact within the admitted
agent's session. Apply the same scope to managed evidence records and private sandbox reads.
Return the same missing result for foreign and absent artifacts. A viewer URL grants no access. Preserve a validated
viewer destination through sign-in without allowing an arbitrary redirect.
Serve recognized viewer deep links through the Console entry point. Preserve the session's unsent draft and actual
reader origin. A direct link returns through the session's capture list to its conversation without a Back loop.
Keep the original run identity for archived evidence.

Serve only declared media types with private, no-store caching, `nosniff`, and safe filenames. Authorize byte-range reads
before streaming video. Validate range bounds and distinguish a partial response from a complete file. Never expose a
public bucket URL as a substitute for an authenticated media route.

Stream sandbox media across the standard Durable Object `fetch` boundary after service authentication and scoped
namespace binding. Keep metadata on JSON RPC. The object's fetch handler accepts only its canonical scoped media GET
route and rechecks the bound evidence owner before accessing R2. Preserve range and response headers without buffering
the whole artifact or returning a streaming `Response` through cross-object RPC.

Record runtime-observed capture time, machine, tab, URL, media size, digest, and dimensions. Record an observed Git head
and dirty state only from the actual inspected checkout; otherwise say that revision provenance is unavailable. A
checkout observation does not prove which revision a remote page serves. Model labels cannot supply verification.

Keep capture completion separate from application test success and deployed-revision verification. Put durable viewer
links in PRs through ordinary authorized application operations. Provider-specific attachment publication belongs to
the application CLI, outside mechane. Unavailable native attachments never authorize another credential or public
disclosure implicitly. An explicitly approved provider copy has an independent access and revocation lifecycle.

### Checks

Trace the Console's `session-evidence-read.ts` requests through `managed/console-evidence.ts`. Check the managed
session evidence store and installed computer routes against the same workspace, agent and session.
Through the actual API, verify saved media remains readable after machine replacement, failed saves are unavailable,
and repeated capture identities do not create new content. Remove workspace membership and verify both metadata and
content reads fail, including byte-range requests. Check another session's artifact has the same response as an absent one.

Exercise full, open-ended, suffix, and invalid video ranges. Follow a viewer link through sign-in. Inspect returned
provenance for an observed checkout and an unrelated URL. Confirm neither capture state nor a caller-provided label
becomes a test-pass assertion. Live PR qualification checks that an authorized reviewer can open the saved link.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Trusted runtime code binds each capture to its workspace, mech, session, run, and tool call. {#capture-identity}

Derived from this contract’s Rules and Local adaptations.
