# mechane

mechane runs persistent agents in sandbox computers. Give an agent a job, reconnect to its session, and inspect what its
tools did in the Console or CLI.

mechane implements the supported parts of Anthropic’s hosted Claude Managed Agents API. An application can keep
Anthropic’s SDK or `ant` CLI and send new work to a mechane installation. Recreate the resources your application uses
at the destination. Existing sessions stay at their original service.
[Migration guide](workspaces/core/docs/migrate-managed-agents.md) ·
[Supported features and exclusions](workspaces/core/docs/managed-agents-compatibility.md)

## Start

Start Docker and select the release-qualified celld build described in [development setup](.config/README.md). From a
source checkout:

```sh
.config/bootstrap.sh
export PATH="$HOME/.local/bin:$PATH"
mise run dev
```

Open the printed Console URL. Source development retains local state and supplies deterministic identity and model
fixtures. Use `mise run dev -- status` to inspect it and `mise run dev -- cli --help` for its source CLI. App/UI reload
is automatic; environment or guest source changes use explicit apply through the
[local guide](workspaces/core/packages/node/stack/README.md).

| Installation | Start here                                                   | Requirements                                               |
| ------------ | ------------------------------------------------------------ | ---------------------------------------------------------- |
| Local source | [Local guide](workspaces/core/packages/node/stack/README.md) | Pinned tools, qualified celld, Docker                      |
| Self-hosted  | [Self-hosting guide](workspaces/core/docs/self-hosting.md)   | Cloudflare Workers, Containers, R2, Postgres, GitHub OAuth |

Start an agent session with Anthropic's `ant` CLI or the Managed Agents SDK. Set `ANTHROPIC_BASE_URL` to your
installation's origin and `ANTHROPIC_API_KEY` to an installation key. See the
[setup instructions](workspaces/core/docs/self-hosting.md#use).

```sh
ant beta:agents list
ant beta:environments list
SESSION_ID="$(ant --raw-output --transform id beta:sessions create \
  --agent "$AGENT_ID" --environment-id "$ENVIRONMENT_ID")"
ant beta:sessions connect "$SESSION_ID"
```

Select the agent and environment IDs from the lists and use the session ID returned by `create` to continue that
conversation. Workspace policy controls execution access and spending. External replies use the agent's tools.

## Runtime

One Cloudflare Worker serves the API and Console assets. Each agent has one execution slot across its sessions. Each
session runs its own Pi harness and retains its events. Postgres owns shared control authority, credentials, grants,
accounting and capacity. Sandbox Durable Objects, guests, and R2 own commands and committed home files.

Install immutable, qualified Worker, Console, guest, and database-tool artifacts. Operators do not rebuild application
source. Infrastructure configuration and runtime workspace records have separate owners.

## elements

[mechane elements](https://github.com/mechane-ai/elements) is the reusable React design system behind the Console.

```sh
bun add @mechane-ai/elements react react-dom
```

Load `@mechane-ai/elements/styles.css` once and import the families you use, such as `/forms`, `/content/code`, or
`/charts/cartesian`. The package includes compiled ESM, TypeScript declarations, and CSS. Start with the
[component guide](workspaces/core/docs/components.md) or the
[npm package](https://www.npmjs.com/package/@mechane-ai/elements).

## Documentation

- [Console](workspaces/core/docs/console.md): conversations, activity, environments, and trace evidence.
- [Session events](workspaces/core/docs/notifications.md) cover input, external triggers, and responses.
- [Operations](workspaces/core/docs/operations.md): qualification, migration, import, stopping, and recovery.
- [Development](.config/README.md): pinned tools and standalone checks.

`workspaces/core` contains the product. Its [package map](workspaces/core/dependencies.json) declares packages and
layers. Read the [repository contracts](.contracts/index.md) before contributing.

While editing, use `mise -C workspaces/core run check:ui` for Console work or `mise -C workspaces/core run check:quick`
for other source changes, then run a focused test. Use `mise run check:fast` for affected integration checks, which may
start containers. Runtime releases use one [candidate acceptance](workspaces/core/packages/node/distribution/README.md)
against built artifacts. Checks use deterministic providers without cloud accounts or paid models. This public source
builds independently and preserves required third-party attribution.

## License

mechane's original source is available under [Apache-2.0](LICENSE). [NOTICE](NOTICE) retains attribution for copied
third-party materials. Downloaded dependencies keep their own licenses. The software license grants no general right to
mechane trademarks.
