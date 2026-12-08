# Work in an agent session

A session holds one conversation with an agent in a selected environment. Use its ID for follow-ups, tool confirmations,
and history. An agent can have several sessions. A message in one session belongs to that session even while another is
running.

## Start a conversation

Configure your [installation credentials](self-hosting.md#use). Choose an agent ID from `ant beta:agents list` and an
environment ID from `ant beta:environments list`. Save them as `AGENT_ID` and `ENVIRONMENT_ID` in your shell.

```sh
SESSION_ID="$(ant --raw-output --transform id beta:sessions create \
  --agent "$AGENT_ID" --environment-id "$ENVIRONMENT_ID")"
ant beta:sessions connect "$SESSION_ID"
```

The terminal shows the conversation and provides input and tool approval controls. Reconnect with the same command after
closing the terminal. Create a separate session to start independent work.

Send an event from a script and inspect its recorded history:

```sh
ant beta:sessions:events send --session-id "$SESSION_ID" \
  --event '{"type":"user.message","content":[{"type":"text","text":"Inspect the latest deployment."}]}'
ant beta:sessions:events list --session-id "$SESSION_ID"
```

An accepted event can be waiting for processing. A session that needs a tool result or permission can be idle. Use the
event history to distinguish a reply, a pending call and an interruption.
[Anthropic session events](https://platform.claude.com/docs/en/managed-agents/events-and-streaming)

## Route an external trigger

Map each source conversation or work item to its installation and session. Keep the mapping in the application that
receives the webhook or timer. Delivery retries need a stable source identity there. The public event-send API assigns
event IDs on the server. Reconcile a lost response against history before sending again; repeating a user message can
start more work.

Send an approval or tool result to the session and event ID that requested it. Keep Slack posts, reactions, GitHub
writes and business approvals in their respective tools. A reply in the session is visible to its clients. Publishing
that reply to an external channel requires a separate tool call.

## Schedule a new session

Use a Managed Agents deployment for work that should start with a fresh conversation each time. Set a cron expression
and timezone, then list deployment runs to find the session created for each occurrence. See the
[migration example](migrate-managed-agents.md) and the [Console controls](console.md#deployments).

## Authorize exo work

A workspace owner can authorize exo to wake an existing session from the Mechane CLI. Sign in with the owner account and
choose a new target file in a private directory:

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-authorize "$SESSION_ID" --target-file "$TARGET_FILE"
```

Open the link printed in the terminal, check the session and request ID, and approve. The request expires after ten
minutes. The CLI saves the authorized workspace ID, session ID, and credential together in the target file. Pass that
file to `exo work create` or `exo work update` with `--wake-target "@$TARGET_FILE"`. After exo saves it, remove the
local copy. The grant lasts 90 days.

The session's **exo Work access** dialog also supports direct issuance and revocation. A direct issue shows the owner
the credential once. The [exo CLI skill](https://exo.systems/cli/SKILL.md) describes how the agent claims a work run.

The credential authorizes a wake carrying an exo work run ID for that session. The agent still needs its own exo session
to claim and complete the work. A retry with the same wake occurrence returns the previous admission. The Mechane
session admits a wake when it can accept the message. exo owns the work schedule and tracks completion.

## Schedule a routine

A routine wakes an existing managed session at a fixed interval. Pick a session with the agent, environment and tools
the task needs. Create a routine with the CLI or from that agent in the Console. The CLI returns its stable routine ID.

```sh
mechane routine create --session-id "$SESSION_ID" --name "Review incoming work" --interval-minutes 15 \
  --instructions 'Review the incoming work. Use {{occurrence_id}} as the retry key for writes.'
mechane routine list
mechane routine show "$ROUTINE_ID"
mechane routine run "$ROUTINE_ID" --occurrence-id "$OCCURRENCE_ID"
mechane routine pause "$ROUTINE_ID"
mechane routine resume "$ROUTINE_ID"
```

Supply a fresh UUID with `--routine-id` on create or `--occurrence-id` on run to bind subsequent retries to the same
request. Each wake carries its occurrence UUID in the session message. Mechane replaces `{{occurrence_id}}` in the
instructions with that value. A lost admission reply reuses the same event identity. A busy session holds one pending
wake. When it becomes available the schedule skips missed intervals and keeps its original minute cadence. A pause
cancels waiting wakes. Run explicitly to wake a paused routine once. Resume starts a fresh interval.

The session creator and workspace owners can manage its routines. The deployment rechecks the creator's workspace
membership and authority to use the target session before delivering pending work. Read `last_delivered_at` as the time
the session admitted the input. Task completion and external operation receipts remain with their owning services.

An agent can use installed CLI tools and skills from its session environment. For an example, see the
[exo CLI skill](https://exo.systems/cli/SKILL.md).

## Reconnect

A live event stream begins when you open it. Open the stream before sending input. To reconnect, open a new stream, list
the retained history and skip events whose IDs you have already processed. Keep a separate cursor and set of seen events
for each session or thread.

The [environment guide](agent-environments.md) covers files and tools. The [operations guide](operations.md) covers
installation recovery.
