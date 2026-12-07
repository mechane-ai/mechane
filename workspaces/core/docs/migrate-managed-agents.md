# Move a hosted Claude Managed Agents application to Mechane

Keep your Anthropic SDK or `ant` CLI and use Mechane as the destination for Managed Agents calls. Move the app's
configuration and resources first, then switch new work to the destination. Existing sessions and transcripts remain
available from their original service.

## Prepare the destination

1. Check your app's features against the [compatibility reference](managed-agents-compatibility.md). Pay particular
   attention to cloud environment packages, MCP OAuth, webhook subscriptions and multiagent settings.
2. Obtain the installation origin, workspace access and a credential. Choose a model offered by the installation. Select
   an installed environment or provision a self-hosted worker, then verify its tools, files and network access. See
   [installation access](self-hosting.md#use) and [environment setup](agent-environments.md).
3. Recreate each resource your agent references. Upload custom skill bundles and files, create vaults and supply their
   secrets from your secret manager. Create destination memory stores and copy the current memory contents your app
   needs. Recreate referenced subagents before their coordinator. Record the destination IDs and versions.
4. Point the client at the destination and update its configured resource IDs. Use separate credentials for each origin.
   Scope these settings to your Managed Agents client if the application also calls the Claude Messages API.

For an installation key, set the origin and supply the key from your secret manager:

```sh
export ANTHROPIC_BASE_URL="$MECHANE_ORIGIN"
export ANTHROPIC_API_KEY="$MECHANE_API_KEY"
ant beta:environments list
ant beta:agents list
```

For an OIDC-only installation, pass a signed token from a configured issuer as the SDK's bearer credential. Use the
principal that will create sessions in production when verifying environment and tool access.

## Run the same application

The [runnable example](../packages/node/smoke/clients/managed-migration.mjs) uses the stock Anthropic TypeScript SDK.
Point it at a disposable workspace with an existing environment. It creates an agent, sends a message, and exercises
scheduled and manual deployment runs. The agent and deployment belong to the example; the environment is supplied by the
caller. After repository setup, run it from the repository root against a local Mechane installation:

```sh
export MIGRATION_MODEL="$MODEL_ID"
export MIGRATION_ENVIRONMENT_ID="$ENVIRONMENT_ID"
mise -C workspaces/core exec -- node packages/node/smoke/clients/managed-migration.mjs
```

For a remote origin, add `--allow-remote`. To compare both providers, run the
[comparison script](../packages/node/smoke/clients/compare-managed-migration.sh) from the repository root. It runs the
same application against both destinations and compares the observed behavior. Set `HOSTED_API_KEY`,
`HOSTED_ENVIRONMENT_ID` and `HOSTED_MODEL` for the Anthropic test workspace. Set `MECHANE_ORIGIN`, `MECHANE_API_KEY`,
`MECHANE_ENVIRONMENT_ID` and `MECHANE_MODEL` for the Mechane test workspace. These runs create resources and consume the
selected workspaces' budgets.

```sh
mise -C workspaces/core exec -- sh packages/node/smoke/clients/compare-managed-migration.sh
```

## Switch a scheduled application

Keep the app's `beta.deployments` calls. Set the destination agent, environment, and optional resource IDs. Keep the
cron expression, IANA timezone, initial events and supported budget configuration. For a local-time schedule, check the
[clock-change behavior](managed-agents-compatibility.md#repeated-local-times) before cutover. A scheduled or manual run
opens a fresh session with the pinned agent version. List deployment runs to get the resulting session ID or creation
error.

1. Create the destination deployment without a cron schedule. Verify a manual run with a task that has no production
   effects. Inspect its initial event, session output and run record.
2. Pause the source schedule and account for its in-flight sessions. Update the destination deployment with the intended
   cron expression, timezone and production instructions. Disabling future triggers leaves previously started sessions
   running.
3. Observe one scheduled run and the result in the system where the agent acts. To roll back, pause the destination
   schedule, account for in-flight work, and resume the source.

Use a [Mechane routine](notifications.md#schedule-a-routine) when a timer should deliver another message to the **same**
session. This is a Mechane extension. Use a deployment when each occurrence should start a new session.

[Anthropic scheduled deployments](https://platform.claude.com/docs/en/managed-agents/scheduled-deployments) ·
[Mechane Console deployment controls](console.md#deployments)
