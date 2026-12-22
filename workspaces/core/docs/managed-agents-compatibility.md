# Hosted Claude Managed Agents compatibility

mechane targets applications built for **Anthropic-hosted Claude Managed Agents**. For each supported feature the
application uses the stock SDK or CLI. This page covers behavior, setup, and exclusions that affect migration. The
[operation matrix](../packages/shared/managed-protocol/upstream/compatibility-matrix.json) lists HTTP operations from
the [pinned SDK specification](../packages/shared/managed-protocol/upstream/README.md). See the
[migration guide](migrate-managed-agents.md) to move an application.

| Hosted feature                           | mechane behavior                                                                                                                                                                                                  | Migration action                                                                                                                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agents, sessions and events              | Versioned agents, separate session histories, tool results, interrupts and live streams use the Managed Agents API. A named agent has one active execution slot across its sessions.                              | Recreate agents and use their destination IDs. Send tool results to their originating session and thread. Open a fresh stream, list retained history, and deduplicate by event ID on reconnect. |
| Cloud environments                       | The environment API accepts `self_hosted`. The installation can supply a managed sandbox or accept an external worker.                                                                                            | Select a destination environment. Provision its dependencies and network access and issue destination worker credentials.                                                                       |
| Models, budgets and web tools            | Model offerings and list prices are installation settings. Built-in web tool declarations require installation support. The model gateway transport omits built-in search and fetch from model calls.             | Select an offered model with the capabilities and pricing your budget requires. Provide an authorized MCP or custom web tool on the gateway transport.                                          |
| Files and Git resources                  | The beta Files API handles uploads and downloads. Git access uses the installation's host policy and a destination credential. A file attached to a worker is distinct from content passed directly to the model. | Upload source bytes, use the returned file ID, and provision Git credentials. For model-visible images and PDFs, use supported base64 content.                                                  |
| Memory stores, skills and vaults         | The service stores these resources per installation. Uploaded custom skills and static bearer MCP credentials are supported. Hosted MCP OAuth refresh is excluded.                                                | Copy the current memory contents you need, upload custom skill versions and supply vault secrets anew. For OAuth-based integrations, arrange a supported credential lifecycle before switching. |
| Multiagent tools                         | Coordinators can delegate to pinned predefined agents and receive their reports. The `multiagent_20261001` configuration excludes workflows, advisor and inline agent definitions.                                | Recreate the roster using destination agent IDs. Check any use of those excluded modes before switching.                                                                                        |
| Scheduled deployments                    | Cron deployments and manual runs open fresh sessions. The Deployments API exposes pause, unpause, archive and run history.                                                                                        | Keep the deployment API and supply destination resources. Use the run record to find the session or the reason creation failed.                                                                 |
| Outbound webhooks                        | Anthropic-style webhook subscriptions and delivery are excluded, including deployment and deployment-run notifications.                                                                                           | Poll deployment runs and stream or list session events. Consumers requiring signed HTTP callbacks need a delivery integration.                                                                  |
| Dreams, hosted tunnels and user profiles | These hosted feature families are explicitly excluded.                                                                                                                                                            | Use reachable, authorized MCP endpoints where applicable. An application that requires dreams or hosted profile operations needs a different implementation for those calls.                    |

Anthropic documents differences between its own hosted and self-hosted products. Some features absent from its
self-hosted product, including scheduled deployments and beta file uploads, have implementations in mechane. Use the
mechane operation matrix and the installation's capabilities to choose how to migrate.

## MCP credentials and retained results

[Personal connections](console.md#read-from-a-personal-connection) are browser-only reads by an owner. They grant no
session access. Their OAuth credentials cannot be used as Managed Agents vault credentials. Their results never enter
the agent event stream.

A consumer assistant connector does not transfer to a Managed Agents installation. The vault accepts `static_bearer` for
an allowed server URL. Creating or validating an `mcp_oauth` credential is unsupported. An
[agent identity](self-hosting.md#mcp-and-agent-identity) authenticates the agent to a configured audience. It cannot
supply a user's OAuth consent, refresh or revocation flow. Use a supported client if a provider requires OAuth.

An approved MCP result can enter the next model request. Session history retains `agent.mcp_tool_result` events after
credential revocation. Archiving a session preserves that history. Credential redaction and response size limits still
allow private tool content through. If the provider limits reuse or retention, trace a synthetic marker through event
replay, model requests, [memory revisions](self-hosting.md#memory-version-retention), logs, backups and evaluation
outputs before connecting. Include copies in clients and external services when verifying deletion.

The [local MCP scenario](../packages/node/smoke/src/compute/remote-tool-grants-honor-policy.ts) checks approval, static
credential rotation and revocation. It reads the earlier result again after revocation.

## Application-owned work

A client using Claude Managed Agents can use the supported SDK operations without configuring exo. The
[exo wake exchange](notifications.md#worked-wake-exchange) is an optional mechane extension under
`/api/v1/workspaces/…`. It requires a separate session grant. A wake either delivers a message to that session or
invokes an [approved command](self-hosting.md#run-exo-work-without-a-model-turn) with no model turn. exo keeps the
schedule, retries and source result.

The Personal workspace owner can explicitly approve either or both uses of a message grant.

- [Program execution](programs.md#approve-execution) runs a named JavaScript program without a model or new session.
- [Sealed runs](notifications.md#start-a-sealed-exo-run) start paid model sessions with only the exo tools. Renewal
  clears this permission. Each session has a fixed budget and deadline.

When switching providers, keep application-owned schedules and completion checks in the application. An integration that
depends on direct execution needs a replacement runner on a host without this extension. Changing the SDK base URL alone
cannot move a grant, an installed command or its secrets.

## Resuming a failed input

The creator of an installed session can request one continuation of the latest failed input after a transient model
rejection or unconfirmed delivery. Check `GET /v1/sessions/{session_id}` before requesting a continuation. Only proceed
when `status` is `idle`, `stop_reason.type` is `retries_exhausted` and `stop_reason.can_resume_failed_input` is `true`.

This mechane extension requires the same signed OIDC issuer, subject, context ID and source timestamp as session
creation. Worker credentials cannot resume an input. The flag identifies the model failure only. Admission still checks
the current turn, tool receipts, dispatch authority and budget. An unconfirmed request may have incurred a charge.

Send one new `user.message` to `POST /v1/sessions/{session_id}/events?resume_failed_input={event_id}`. Use the original
failed user message's `sevt_…` ID. The usual `data` array contains the accepted message with a new event ID. If the
response is lost, repeat the identical request to recover that ID. A changed continuation or an ineligible turn returns
HTTP 409. Never drop the query parameter on retry. An ordinary send creates a separate input.

## When workers start

Send the first prompt before waiting for an installed computer. An installed session queues work when a primary or
delegated thread needs a worker tool and has any required approval. Idle sessions, model-only turns and client tools can
finish without a computer. An external environment queues its first assignment at session creation.

## External worker key lifetime

An administrator can request a lifetime of 1 to 1095 whole days when issuing an environment key with
`POST /internal/managed/environments/{environment_id}/keys?expires_in_days=1095`. Omitting the parameter keeps the
365-day default. Use the returned `expires_at` to plan rotation. Issuing a new key leaves existing keys unchanged. After
confirming the replacement works, revoke the old key with
`DELETE /internal/managed/environments/{environment_id}/keys/{key_id}`.

## Custom tools on external workers

For a dedicated external environment, set `metadata.mechane_custom_tool_dispatch` to `worker` before sending a turn. A
pending custom tool call can then queue a new assignment after the original worker stops. The worker still needs a valid
environment key and a session lease. It answers the original `agent.custom_tool_use` with a matching
`user.custom_tool_result`.

By default the client handles custom calls. Installation-managed sandboxes ignore this setting. Use one handler for each
tool so a client and a worker cannot both perform the same action.

## Repeated local times

A daily `30 1 * * *` deployment in `America/Los_Angeles` illustrates a scheduling difference. When clocks move back,
Anthropic documents two runs at 1:30 a.m. mechane schedules the first occurrence and skips the second. Both services
skip a local time that disappears when clocks move forward. Check whether your job needs both occurrences before
cutover. A UTC schedule avoids the clock change and shifts relative to local time as the offset changes.
[Anthropic scheduling behavior](https://platform.claude.com/docs/en/managed-agents/scheduled-deployments) ·
[mechane scheduling tests](../packages/worker/server/testing/managed-deployments.ts)

## Behavior checks

The [SDK lifecycle scenario](../packages/node/smoke/src/managed-agents/managed-agent-lifecycle.ts) exercises normal
agent and session requests. The
[files scenario](../packages/node/smoke/src/managed-agents/managed-files-and-sdk-drop-in.ts) covers resource handling.
The [delivery checks](../packages/worker/server/testing/managed-deployments.ts) cover duplicate prevention, automatic
pausing and retries. To verify a real scheduled run, use the
[migration example](migrate-managed-agents.md#run-the-same-application) in a disposable workspace.

[Hosted Managed Agents](https://platform.claude.com/docs/en/managed-agents/overview) ·
[Anthropic self-hosted differences](https://platform.claude.com/docs/en/managed-agents/self-hosted/differences)
