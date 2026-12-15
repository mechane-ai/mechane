---
id: managed-agents-compatibility
kind: boundary
owner: mechane
governs:
  - "docs/migrate-managed-agents.md"
  - "docs/managed-agents-compatibility.md"
  - "packages/shared/managed-protocol/**"
  - "packages/worker/managed-store/**"
  - "packages/shared/protocol/**"
  - "packages/shared/client/**"
  - "packages/worker/server/**"
  - "packages/worker/runtime/**"
  - "packages/worker/control-store/**"
  - "packages/worker/sandbox/**"
  - "packages/node/smoke/**"
---

# Managed agents compatibility

Support migration from hosted Claude Managed Agents, publish feature differences, and verify stock application and worker clients.

### Rules

Use Anthropic's hosted Claude Managed Agents service as the migration reference. For supported behavior, keep
application calls portable across destinations using the stock Anthropic SDKs and CLI. Document changes to credentials,
environment setup, resources and IDs in the migration guide. Publish field restrictions, observable behavior differences,
installation requirements and explicit exclusions in the feature reference. Cover session events and outbound delivery
as well as request paths. Use the self-hosted profile to explain individual differences.

For scheduled deployments, match the hosted session lifecycle or document the specific exception. mechane interval
routines are an extension that wakes an existing session. Each deployment run creates a fresh session on successful
dispatch. Keep the external
schema and stable resource IDs independent of private database keys, operator authentication and native trace IDs.
Browser and public clients dispatch the same domain operation after authenticating through their respective boundaries.

Session history is durable and scoped. Live streams start at subscription and support gap-free client recovery by
opening a fresh stream, listing retained history and deduplicating by event ID. Disconnecting a stream never cancels
execution. Preserve specified event ordering, early results, interrupt scope and version pinning. Creator access,
worker environment keys and per-session work credentials have separate authority. Keep worker credentials scoped to
their intended work, and irreversible external effects tied to a durable receipt. A repository transfer uses the
session's bound repository, the installation's current policy and the current vault credential. Only the upstream
Git service receives that credential. When OIDC-only access is configured, a server or member API key cannot bypass
it. Derive creator access from the verified principal and role. Developers can use shared environments without
administering them.
Archive retains history. Successful deletion removes the session's private state, guest and output files while retaining
other sessions and independent resources.

### Checks

Review new upstream path families and hosted behavior changes when updating the SDK pin. Verify that
`packages/shared/managed-protocol/upstream/compatibility-matrix.json` explicitly classifies every Managed Agents and
adjacent beta operation from the pinned OpenAPI fixture as `implemented` or `excluded_self_hosted`, that every
`implemented` operation is projected into `requests.generated.json`, and that every `implemented` operation is
dispatched in `packages/worker/server/src/managed/` via `generate-requests.mjs --check`.

Run unmodified Anthropic SDK clients against the compiled service and inspect their actual request and response shapes.
Exercise the same migration example on both services with destination-specific configuration. Run local fixture checks
without external credentials. Record a hosted comparison separately when operators run one.
Cover create with initial events, ordered histories, session-local tool results, error envelopes, filtering and
pagination, revocation and stream reconnection. Qualify an unmodified external worker through an actual claim, tool
execution, heartbeat and terminal response. Check a real clone, an allowed push, a rejected push and rotation of
its write-only credential. Record application, worker and live deployment evidence separately.

Open two sessions for the same agent through the SDK. While one waits on a client tool, finish a turn in the other.
Send the tool result to the wrong session and require rejection. Send it to the originating session and observe one
resumed turn. For a coordinator that declares itself as a child, send a follow-up to the same child thread and
verify that it recalls its earlier task. Inspect both histories to confirm the parent received the child's report
and the child's private tool output stayed in the child thread.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

No rule of the registry decides this contract; review does.

<!-- End of the generated block. -->

## Supported Managed Agents operations follow the hosted Claude migration reference. {#hosted-compatibility}

Derived from this contract’s Rules and Local adaptations.
