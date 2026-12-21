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

Schedule hosted imports in **Agent schedules** in exo. Leave mechane routines and deployments unset. Google and Garmin
use a reviewed command with no model. A hosted skill checks for changes first. Only work that needs judgment goes to the
model.

### Approve hosted imports together

Start in exo Connections. Review one provider at a time. Each source gets its own agent, session, enrollment key and
wake grant. The [registered exo client](self-hosting.md#register-exo-for-read-only-automation-sharing) lets you install
imports without sharing automations.

| Import                                                      | Check before approval                                  | Schedule in exo Work |
| ----------------------------------------------------------- | ------------------------------------------------------ | -------------------- |
| [Gmail](https://exo.systems/connections?provider=gmail)     | Mailboxes and history windows                          | Hourly               |
| [Google Calendar](https://exo.systems/connections)          | Calendars and destinations                             | Every 15 minutes     |
| [Garmin](https://exo.systems/connections?provider=garmin)   | Sources, start dates, time zones and activity owner ID | Daily                |
| [Todoist](https://exo.systems/connections?provider=todoist) | Projects and two-way edits                             | Hourly               |
| [Librarian](https://exo.systems/work-items)                 | Folder, file contents and organization permissions     | Daily                |

1. Choose your sources in exo and continue to mechane. Authorize Google accounts in exo, which keeps the Google
   credentials.
2. Sign in to the Console with the same GitHub account you use for exo. Choose a workspace you own with sandbox
   capacity. Use your personal workspace for private imports.
3. Check both workspaces, the sources, the importer and the 1,095-day term. For new Garmin imports, enter your Garmin
   Personal API key once in the Console. mechane stores a separate encrypted copy for each new source.
4. For a skill, review the data the model can see and edit. Bash runs with a key for that source. A trial or later
   review can incur model charges.
5. Approve the listed imports. **Installed** means the assignment is ready. Check the trial in **Agent schedules**. exo
   starts the schedule after the matching receipt commits.

If setup stops partway through, retry the remaining imports in the same tab. If the request expires, return to exo for a
new review. A completed installation stays in place.

Use the original mechane workspace when exo offers an update or renewal. Check the listed schedules and sources. Garmin
keeps the key, start date and time zone for each import. Enter a key only when adding a source.

- **Update** installs the reviewed program in a new session and retires the previous grant. mechane archives a
  dedicated, idle agent it provisioned for that assignment and removes unused Garmin credentials specific to that grant.
  Manually configured agents, shared resources, sessions and run history stay in place.
- **Renew** rotates access for the same session when the program is unchanged.

Revoke a session's wake grant in **exo Work access** to stop deliveries to it. Pause its schedule in exo Work.

### Program checks

Use the dedicated agent from an approved hosted Todoist import. Its `todoist-sync` program can propose which side of a
linked edit to keep. exo checks the proposal before writing. The program sees only change IDs, eligibility and changed
field names. The session can still read private records when it handles a review.

As the workspace owner who created the agent, set `MECHANE_WORKSPACE` and `AGENT_ID` to the mechane workspace and
managed agent IDs. Use the mechane agent ID even if you also have an exo agent UUID. Review
[program.js](https://exo.systems/cli/todoist/program.js) and
[program.test.json](https://exo.systems/cli/todoist/program.test.json). Run these commands from their directory. Keep
secrets out of the source and use synthetic test data.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program list "$AGENT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program save "$AGENT_ID" todoist-sync --source program.js
mechane --workspace "$MECHANE_WORKSPACE" program show "$AGENT_ID" todoist-sync
```

Saving creates a Git revision without activating it. For an existing program, inspect it first and add
`--parent "$HEAD_REVISION"` to save against the current head. Set `REVISION` to the full commit ID you reviewed.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program test "$AGENT_ID" todoist-sync --revision "$REVISION" --input program.test.json
```

Check the returned decisions against the fixture. Expect `use-todoist` for completion, `use-exo` for the title and
`review` for the ineligible date. A test runs the default JavaScript export with JSON in an isolated Worker without
outbound access or source credentials. It cannot write to either app. Each of the source, JSON input and JSON output
must fit in 64 KiB.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program activate "$AGENT_ID" todoist-sync --revision "$REVISION"
```

After activation, you can ask the agent in its approved session to maintain the program. For example, ask “Send all
deadline changes to review. Save and test a draft, then show me the results before activation.” An exo wake cannot
authorize edits.

In exo, choose **Set up program checks** on the active Todoist schedule between runs. This changes hourly checks to
checks every two minutes. Only conversation requests spend wake slots, up to 24 per rolling day or the schedule's lower
limit.

Open **Programs** on the agent in the Console. Select `todoist-sync` to compare active and latest revisions, inspect
recent revisions and check recent runs. Each list shows up to 100 entries. To inspect an older commit, add
`--revision "$REVISION"` to `program show`. Each live run keeps its original revision across retries. Use
`mechane --workspace "$MECHANE_WORKSPACE" program runs "$AGENT_ID" todoist-sync` to inspect revisions and errors.
History omits input and output. Check the matching receipt in exo for the sync result. Three consecutive failed live
invocations disable the active revision. A retry of the same batch counts once. Test a fix or restore a tested revision
before resuming program execution.

To roll back, activate an earlier tested revision. To stop, turn off program checks in exo to restore the previous
cadence. Run `mechane --workspace "$MECHANE_WORKSPACE" program disable "$AGENT_ID" todoist-sync` to prevent future use
and agent edits while retaining history. Disabling only in mechane can still leave exo requesting conversational
reviews.

### Set up a session manually

For other hosted imports, follow the [direct command setup](self-hosting.md#run-exo-work-without-a-model-turn).

Existing calendar and sleep imports can keep their message grants until the owner moves them to direct execution.

For a **conversational wake**, sign in as a workspace owner and choose a new target file in a private directory.

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-authorize "$SESSION_ID" --target-file "$TARGET_FILE"
```

Both CLI modes default to 90 days. Pass `--grant-days 1095` for a three-year grant. Review the request in your paired
chat or open the link printed in the terminal. Check the session, request ID and duration before approving. The request
stays open for 24 hours.

If the CLI stops before saving the approved target, rerun the same command with the same files. A private `.pending`
receipt beside the target lets the CLI resume the exact request. The CLI clears the receipt once it saves the target.
Pass the target file to `exo work create` or `exo work update` with `--wake-target "@$TARGET_FILE"`. After exo saves it,
remove the local copy.

The session's **exo Work access** dialog lets an owner choose a grant duration, issue a credential directly, or revoke a
grant. The Console shows a newly issued credential once. Issuing a credential alone leaves the command unconfigured.

### Renew the same wake grant

Copy the grant ID from **exo Work access** on the original session. As the issuing owner, select that grant explicitly
and use a new private file.

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-authorize "$SESSION_ID" \
  --renew-grant "$GRANT_ID" --target-file "$NEW_TARGET_FILE"
exo work install-wake "$WORK_ID" --workspace "$EXO_WORKSPACE" --wake-target "@$NEW_TARGET_FILE"
```

Compare the displayed grant ID, session and duration before approval. The old credential stops working immediately on
approval. Renewal keeps the installed command digest. Omit `--direct-command-file`. If interrupted before the target is
saved, resume with the same command and file. Once saved, finish `exo work install-wake` with that file and remove the
local copy. A revoked grant stays revoked. A second grant cannot recover a pending delivery.

### Check delivery

The credential authorizes a wake carrying an exo Work run ID for that session. In message mode, the agent runs
`exo work run execute RUN_ID --json` from its enrolled exo agent directory. It needs its own exo session, as described
in the [exo CLI skill](https://exo.systems/cli/SKILL.md).

exo Work owns scheduling, run IDs, claims and retries. A bearer-authenticated `GET` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake` checks the live grant without sending work. It
returns the grant ID, duration, expiry and command digest. A null digest means session message delivery. See
[direct execution](self-hosting.md#run-exo-work-without-a-model-turn) for approved commands.

### Worked wake exchange

Send the wake credential as a bearer token on both requests. Here is a synthetic `GET` response for a
[direct installation](self-hosting.md#run-exo-work-without-a-model-turn).

```json
{
  "grant_id": "fbd4e442-89f2-4ea5-b6ef-c4f706e4b8bc",
  "grant_days": 90,
  "expires_at": "2027-03-14T12:00:00.000Z",
  "command_digest": "sha256:af1dcdb196eb2388a854bb765577a4268ba9bde7b6fca433d151aecf336f89e3"
}
```

Compare the digest with the value approved at setup. A direct `POST` to the same endpoint requires that exact digest.

```json
{
  "occurrence_id": "c1f04907-da71-48cf-8254-57e25db04053",
  "run_id": "6b77f88e-5e04-49ce-9792-cd735ea31b21",
  "command_digest": "sha256:af1dcdb196eb2388a854bb765577a4268ba9bde7b6fca433d151aecf336f89e3"
}
```

For a message grant, `GET` returns `"command_digest": null`. Omit that field in the message `POST`.

```json
{ "occurrence_id": "45e63425-80b5-4999-b343-117e50136d04", "run_id": "d0b529c2-adfa-48ca-87cb-eb0452f369fe" }
```

If the session is busy, the direct request above returns a reservation.

```json
{
  "status": "pending",
  "grant_id": "fbd4e442-89f2-4ea5-b6ef-c4f706e4b8bc",
  "occurrence_id": "c1f04907-da71-48cf-8254-57e25db04053"
}
```

Retry the identical body when the session is available. If the reply is lost, repeat that same request. Even after
[renewing the grant](#renew-the-same-wake-grant), the new bearer credential recovers the same admission and event IDs.

```json
{
  "status": "admitted",
  "grant_id": "fbd4e442-89f2-4ea5-b6ef-c4f706e4b8bc",
  "occurrence_id": "c1f04907-da71-48cf-8254-57e25db04053",
  "admission_id": "6621ba14-01ce-4896-9a49-3dd70f47af7c",
  "event_id": "sevt_582a28fed98246af920c6f70227687d9"
}
```

With session access, find `event_id` in the session event list. For a direct wake, it identifies the `agent.tool_use`
event. Its `user.tool_result` references the same ID in `tool_use_id`. For a message wake, it identifies the
`user.message` event.

A conflicting grant, run or command returns HTTP 409. Check the assignment before retrying. Only exo decides when
recovery needs a new occurrence for the same run.

As the source owner, inspect the run and its source evidence in the assigned exo workspace.

```sh
exo work run show "$RUN_ID" --json
exo work check "$WORK_ID" --run-id "$RUN_ID" --json
```

`pending` reserves delivery. `admitted` confirms admission. A hosted skill returns an admission ID without an
`event_id`. An empty check can finish without a message. For a direct command, its tool result shows the exit status.
Only a matching source receipt or checkpoint in exo confirms the import, even when nothing changed.

### Start a sealed exo run

A message grant also starts a sealed exo run in a new session. Send the wake credential as a bearer token in a `POST` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-runs`. A command grant cannot start runs.

```json
{
  "occurrence_id": "45e63425-80b5-4999-b343-117e50136d04",
  "run_id": "d0b529c2-adfa-48ca-87cb-eb0452f369fe",
  "tier": "fast",
  "agent": { "model": "anthropic/claude-haiku-5.5", "system": "Call the exo context tool first." },
  "mcp": { "url": "https://exo.systems/v1/mcp", "bearer": "exo_run_…" },
  "budget_cents": 25,
  "prompt": "Start the run."
}
```

mechane keeps one on-demand deployment per tier, `exo-fast` or `exo-deep`, in the shared installed environment
`exo-runs`. It writes the agent itself. The agent has one MCP server and one `mcp_toolset`, both named `exo`, with the
`always_allow` policy. It has no other tools, skills or callable agents. The run bearer replaces the static bearer in
the tier vault. It is not stored anywhere else. The deployment budget caps the run's list cost.

```json
{
  "session_id": "sesn_582a28fed98246af920c6f70227687d9",
  "deployment_id": "depl_0b7c5d3e9a2f4c18b6e1d4a7f9c2e5b3",
  "deployment_run_id": "drun_5e1f0c9a7b3d4e2f8a6c1b9d0e7f3a24",
  "sealed_digest": "sha256:8b8ea5720684e163889bd4ba15c64503ccd9ca4ce53f45138611e5d9d70454c7",
  "replayed": false
}
```

The digest is computed from the pinned agent version. It is `sha256:` and the lowercase hex SHA-256 of this UTF-8 JSON,
with no spaces: model ID, system prompt or `null`, each tool as type, MCP server name and policy, each MCP server as
name and URL, then the skill and callable agent counts. The example above hashes this text.

```json
[
  "anthropic/claude-haiku-5.5",
  "Call the exo context tool first.",
  [["mcp_toolset", "exo", "always_allow"]],
  [["exo", "https://exo.systems/v1/mcp"]],
  0,
  0
]
```

Repeating an occurrence returns the same session with `"replayed": true`. A different run or tier for that occurrence
returns HTTP 409. A missing, revoked or command bearer returns 401. A host without this extension returns 404. Too many
attempts return 429. HTTP 409 with `error.type` set to `paused` means the owner paused the tier's deployment. `busy`
means the tier's previous run is still working. Archive a stuck session to clear `busy`. `environment_unavailable` means
the environment cannot be created. A model without pricing or an MCP host outside the allowed list returns 400.

### Review wake requests in a paired chat

Pair from the local CLI environment that will relay choices from your chat. Sign in to mechane once with a workspace
owner account, then start pairing for the exact session:

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-review-pair "$SESSION_ID"
```

Open the Console link within 24 hours and compare its pairing code with the terminal. Select **Pair this chat host** if
they match. The CLI stores the pending pairing in an owner-only profile. If the CLI stops, rerun the same command to
resume the pairing. After browser approval, the paired host can review addressed wake requests for this session and
relay your choices for up to 1,095 days. Revoke a host under **Paired chat hosts** in the session's **exo Work access**
dialog.

Read-sharing consent links opened from exo also allow 24 hours. After consent, exo has five minutes to exchange the
one-time code.

When acting as the relay in a chat host:

1. Read the exact request ID printed by `wake-authorize`. Run
   `mechane --output json session wake-review "$SESSION_ID" "$REQUEST_ID"` on the paired host and the same mechane
   origin.
2. Show the workspace, session, agent, request ID, grant duration and expiration. For renewal, show `renew_grant_id` and
   explain that approval immediately replaces the credential. In Codex hosts with an in-chat choice tool, open the
   native form with **Approve** and **Deny** buttons. Wait for the user's explicit selection. When the host lacks a
   choice tool, direct the user to the Console approval link.
3. Relay an explicit selection with `mechane session wake-decide "$SESSION_ID" "$REQUEST_ID" --decision "$DECISION"`.
   Pipe the exact `result.request.review_handle` from the review result to standard input. Use `approve` or `deny`
   according to the owner’s explicit choice. On mobile, show the session, duration and deadline in ordinary chat text. A
   clear reply to that exact request works when buttons are unavailable. Pairing alone leaves the wake request pending.
   Denial closes the request. If the form is dismissed or times out, leave the request pending. Keep the saved profile
   and review handle in the local CLI environment.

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
request. Each wake carries its occurrence UUID in the session message. mechane replaces `{{occurrence_id}}` in the
instructions with that value. A lost admission reply reuses the same event identity. A busy session holds one pending
wake. When it becomes available the schedule skips missed intervals and keeps its original minute cadence. A pause
cancels waiting wakes. Run explicitly to wake a paused routine once. Resume starts a fresh interval.

The session creator and workspace owners can manage its routines. The deployment rechecks the creator's workspace
membership and authority to use the target session before delivering pending work. Read `last_delivered_at` as the time
the session admitted the input. Task completion and external operation receipts remain with their owning services.

An agent can use installed CLI tools and skills from its session environment.

## Reconnect

A live event stream begins when you open it. Open the stream before sending input. To reconnect, open a new stream, list
the retained history and skip events whose IDs you have already processed. Keep a separate cursor and set of seen events
for each session or thread.

The [environment guide](agent-environments.md) covers files and tools. The [operations guide](operations.md) covers
installation recovery.
