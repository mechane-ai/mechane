---
id: channel-delivery
kind: boundary
owner: mechane
governs:
  - "packages/worker/runtime/**"
  - "packages/worker/server/**"
  - "packages/worker/managed-store/src/store/managed/exo-wake*.ts"
---

# Channel delivery

Route authenticated events to their session and address external publications through explicit tools.

### Rules

Keep platform verification, subscriptions, parsing, formatting, attachments, and delivery receipts in the integration
owner. mechane accepts session events. Chat SDK platform adapters belong with the provider integration.
A platform event is not a privileged model instruction. Installation policy decides which verified events to deliver.

Authenticate the application before admitting events to its agent session. Verify current authority to the session
and thread at the receiving boundary. Verify provider signatures at the integration that accepts provider webhooks.
Body metadata, session creator attribution and tool result text cannot confer authority.

Persist accepted input before acknowledging it. The session event ID records admission. A lost response to an
ordinary user message may leave delivery uncertain. Keep provider delivery identity and reconciliation with its owner.

Publish visible assistant messages as session events. Keep internal reasoning and operator-only diagnostics separate.
Every Slack reply, reaction, GitHub write or other external publication requires an explicit authorized tool call
addressed to a destination. Receiving input, finishing a turn or observing an approval never performs that action.

Keep output authorization and uncertain-delivery reconciliation with the tool's owning service. Use stable operation
identities for repeated calls. A delivery failure cannot rerun completed application work. Current destination policy
still governs retry, and a rendered button or remembered destination cannot grant authority.

### Checks

Send events with different credentials, sessions and call IDs. Verify authorized admission, denial without protected
input, and independent replay after a disconnect. Require zero platform posts for an ordinary agent message or
session status change. Exercise one explicit channel tool call and reconcile its receipt after a lost response.

Run the generated dependency boundaries from the product workspace. Platform adapters cannot enter runtime, server, or
browser source through a new helper. Review the send callsites for implicit destinations and lifecycle-triggered output.

### Local adaptations

<!-- Generated from @mechane/rules by `mise run fix`; change the registry, never this block. -->

- dependency-cruiser `notification-integration-boundary` (125): enforced: Move platform adapters into the external notification producer, such as `createSlackAdapter` in Nexus

<!-- End of the generated block. -->

## The platform integration owns event verification, formatting, attachment handling, and delivery receipts. {#integration-owner}

Derived from this contract’s Rules and Local adaptations.

## Only the issuing owner can rotate the approved wake grant, and renewal preserves its session, occurrence, run and admission identity. {#wake-renewal}

Derived from the exo Work renewal scenarios in `packages/node/smoke/src/auth/verify-exo-wake.ts`.

## Admission and replay check current authority and reject an unrelated grant, a changed command or a revoked credential. {#admission-and-replay}

Derived from the exo Work wake store and the session admission boundary.
