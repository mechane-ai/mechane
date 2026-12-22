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

Set the schedule in exo. Check Dataset schedules under **Updates**. exo checks each result. Leave mechane routines and
deployments unset. Use a [program](programs.md) to calculate a Dataset from approved records. For hosted imports, Google
and Garmin use a reviewed command with no model. Librarian checks for changes first and requests a model turn only for
review.

### Approve hosted imports together

Start in exo Connections or, for Librarian, choose a folder in Files. Review one provider at a time. Each source gets
its own agent, session, enrollment key and wake grant. The
[registered exo client](self-hosting.md#register-exo-for-read-only-automation-sharing) lets you install imports without
sharing automations.

| Import                                                    | Check before approval                                  | Schedule in exo  |
| --------------------------------------------------------- | ------------------------------------------------------ | ---------------- |
| [Gmail](https://exo.systems/connections?provider=gmail)   | Mailboxes and history windows                          | Hourly           |
| [Google Calendar](https://exo.systems/connections)        | Calendars and destinations                             | Every 15 minutes |
| [Garmin](https://exo.systems/connections?provider=garmin) | Sources, start dates, time zones and activity owner ID | Daily            |
| [Librarian](https://exo.systems/runs)                     | Folder, file contents and organization permissions     | Daily            |

1. Choose your sources in exo and continue to mechane. Authorize Google accounts in exo, which keeps the Google
   credentials.
2. Sign in to the Console with the same GitHub account you use for exo. Choose a workspace you own with sandbox
   capacity. Use your personal workspace for private imports.
3. Check both workspaces, the sources, the importer and the 1,095-day term. For new Garmin imports, enter your Garmin
   Personal API key once in the Console. mechane stores a separate encrypted copy for each new source.
4. For a skill, review the data the model can see and edit. Bash runs with a key for that source. A trial or later
   review can incur model charges.
5. Approve the listed imports. **Installed** means the assignment is ready. Check the trial in **Runs**. exo starts the
   schedule after the matching receipt commits.

If setup stops partway through, retry the remaining imports in the same tab. If the request expires, return to exo for a
new review. A completed installation stays in place.

Use the original mechane workspace when exo offers an update or renewal. Check the listed schedules and sources. Garmin
keeps the key, start date and time zone for each import. Enter a key only when adding a source.

- **Update** installs the reviewed program in a new session and retires the previous grant. mechane archives a
  dedicated, idle agent it provisioned for that assignment and removes unused Garmin credentials specific to that grant.
  Manually configured agents, shared resources, sessions and run history stay in place.
- **Renew** rotates access for the same session when the program is unchanged.

Revoke a session's wake grant in **exo Work access** to stop deliveries to it. Pause its schedule in exo under **Runs**.

exo syncs [Todoist](https://exo.systems/connections?provider=todoist) itself. Retired Todoist installations keep their
admission receipts. They accept no new import wakes and release no enrollment key. They cannot start sealed runs.

### Program checks

Follow the [forecast example](programs.md) to save, test and activate a program. Open the Dataset’s **Updates** in exo
to connect it. The Personal workspace owner approves one program by name. Its grant cannot wake the selected session or
start a paid agent run.

exo sends the current wake credential as a bearer token in a `POST` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-programs`. The session identifies the agent. This synthetic
request for one plan opens no conversation.

```json
{
  "run_id": "5b9e6872-93d7-4acd-942c-99a09b7cc952",
  "name": "forecast",
  "input": {
    "inputs": {
      "plans": { "records": [{ "key": "music", "values": { "renews": true, "cents": 1200, "currency": "USD" } }] }
    }
  }
}
```

A successful response identifies the tested revision and returns its proposal.

```json
{
  "run_id": "5b9e6872-93d7-4acd-942c-99a09b7cc952",
  "name": "forecast",
  "revision": "03e1a596c86cf3d52496cf3d52496cf3d52496cf",
  "output": {
    "records": [
      {
        "key": "music",
        "values": { "cents": 1200, "currency": "USD" },
        "inputs": [{ "name": "plans", "key": "music" }]
      }
    ]
  }
}
```

After a lost reply, retry the same request with the current credential for that grant. Preserve the order of JSON keys.
mechane checks access again, reuses the pinned revision and returns the saved result if the run finished. Reusing a run
ID with different input returns HTTP 409. Start a new run in exo when a correction changes the inputs. Only exo can
accept a proposal or assign a separate review.

### Retire a pairing

After exo accepts a replacement or removes an assignment, it asks mechane to revoke only the previous grant. Pausing a
schedule keeps the grant. A lost approval reply can mean exo already accepted the new grant. Check the assignment before
revoking anything manually.

For a browser-approved program or paid agent host, exo sends `POST` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake/retire` with that grant’s bearer token and
`{"grant_id":"fbd4e442-89f2-4ea5-b6ef-c4f706e4b8bc"}`. exo can retry the same request after a lost reply. This operation
does not retire message or command grants.

During a later approval, mechane can ask exo whether an earlier setup still needs its grant. It keeps the grant if exo
cannot confirm that it’s unused.

### Set up a session manually

For other hosted imports, follow the [direct command setup](self-hosting.md#run-exo-work-without-a-model-turn).

Existing calendar and sleep imports can keep their message grants until the owner moves them to direct execution.

For a **message wake**, sign in as a workspace owner. Set `MECHANE_WORKSPACE` and `SESSION_ID` to the workspace and
session IDs. Set `TARGET_FILE` to a new file path in a private directory.

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-authorize "$SESSION_ID" --target-file "$TARGET_FILE"
```

Both CLI modes default to 90 days. Pass `--grant-days 1095` for a three-year grant. Review the request in your paired
chat or open the link printed in the terminal. Check the session, request ID and duration before approving. The request
stays open for 24 hours.

If the CLI stops before saving the approved target, rerun the same command with the same files. A private `.pending`
receipt beside the target lets the CLI resume the exact request. The CLI clears the receipt once it saves the target.
Save the grant UUID printed after `Grant` as `GRANT_ID`. The target file contains a credential. Keep it out of chat and
version control. Pass `--wake-target "@$TARGET_FILE"` to `exo work create` or `exo work update` for an import. Remove
the local file after exo saves it.

The session's **exo Work access** dialog lets an owner choose a grant duration, issue a credential directly, or revoke a
grant. The Console shows a newly issued credential once. Issuing a credential alone leaves the command unconfigured.

### Renew the same wake grant

Copy the grant ID from **exo Work access** on the original session. As the issuing owner, select that grant explicitly
and use a new private file.

```sh
mechane --workspace "$MECHANE_WORKSPACE" session wake-authorize "$SESSION_ID" \
  --renew-grant "$GRANT_ID" --target-file "$NEW_TARGET_FILE"
```

Compare the displayed grant ID, session and duration before approval. The old credential stops working immediately on
approval. Renewal keeps the installed command digest. Omit `--direct-command-file`. If interrupted before the target is
saved, resume with the same command and file. A revoked grant stays revoked. A second grant cannot recover a pending
delivery.

For an import, run `exo work install-wake "$WORK_ID" --workspace "$EXO_WORKSPACE" --wake-target "@$NEW_TARGET_FILE"`.
Remove the replacement file after exo saves it. To replace a program or a paid agent host, start a new browser approval
in exo. Those grants cannot rotate through the CLI.

### Check delivery

The credential authorizes a wake carrying an exo Work run ID for that session. In message mode, the agent runs
`exo work run execute RUN_ID --json` from its enrolled exo agent directory. It needs its own exo session, as described
in the [exo CLI skill](https://exo.systems/cli/SKILL.md).

exo Work owns scheduling, run IDs, claims and retries. A bearer-authenticated `GET` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-work-wake` checks the live grant without sending work. It
returns the grant ID, duration, expiry, command digest and `sealed_runs` flag. Browser approvals for programs and paid
runs also return `purpose`, with `program` for a named program. Only a grant without a purpose or command digest can
deliver a message. See [direct execution](self-hosting.md#run-exo-work-without-a-model-turn) for approved commands.

### Worked wake exchange

Send the wake credential as a bearer token on both requests. Here is a synthetic `GET` response for a
[direct installation](self-hosting.md#run-exo-work-without-a-model-turn).

```json
{
  "grant_id": "fbd4e442-89f2-4ea5-b6ef-c4f706e4b8bc",
  "grant_days": 90,
  "sealed_runs": false,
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

A sealed run opens a fresh, paid model session with only exo tools. For example, exo can ask a reviewer whether two
charges describe one subscription. A program proposal never starts this review by itself. If a reviewer needs a second
opinion, exo authorizes a separate assignment. Retries and delegated work count toward the parent’s run, time and
spending limits.

1. In exo, open [Agent runs](https://exo.systems/runs?tab=agent-runs). Review access and choose **Continue to mechane**.
2. Sign in with the same GitHub account. In your Personal workspace, choose an agent and session you created. Use a
   session separate from program editing and hosted imports.
3. Check both workspaces, the 1,095-day term and the cost. Each session can spend up to US$0.50 and last up to ten
   minutes. Choose **Approve paid runs**. The servers exchange the credential. exo cannot use it to wake the selected
   session or run a program.

If you lose the reply, check **Agent host** in exo. Retry the same approval to recover the grant. Start a new review
only if the link expired and the new host is missing.

To cancel active runs and stop new requests in exo, choose **Remove access** on **Agent host**. exo
[retires the grant](#retire-a-pairing). To stop new paid calls and access to the run credential in mechane, revoke the
grant under **exo Work access** on the selected session. Calls already sent can still incur charges. Granting access
again cannot revive earlier runs.

#### Start and replay

exo sends the wake credential as a bearer token in a `POST` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-runs`. Set a fixed budget of 1 to 50 US cents. The optional
`deadline` uses UTC with milliseconds. It defaults to ten minutes from admission, the maximum. This example abbreviates
the separate run bearer.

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
`always_allow` policy. It has no other tools, skills or callable agents. Only this session can use its occurrence's
bearer in the tier vault. A later run in that tier has its own bearer.

exo verifies the receipt before enabling its tools. Discovery can retry during this handoff. A successful `runs_finish`
ends the review without another paid turn. Closing the issue assigned to the reviewer also ends the run. exo confirms
completion in the tool result’s `_meta["exo.systems/run-finished"]` field. Closing a subordinate issue keeps the
reviewer active. A failed call leaves time to correct the submission within the same limits.

Pause the deployment to block new runs in that tier. Archiving it allows mechane to recreate it. The budget covers
active time and provider calls. Unconfirmed calls keep their reservation.

```json
{
  "session_id": "sesn_582a28fed98246af920c6f70227687d9",
  "deployment_id": "depl_0b7c5d3e9a2f4c18b6e1d4a7f9c2e5b3",
  "deployment_run_id": "drun_5e1f0c9a7b3d4e2f8a6c1b9d0e7f3a24",
  "sealed_digest": "sha256:8b8ea5720684e163889bd4ba15c64503ccd9ca4ce53f45138611e5d9d70454c7",
  "replayed": false
}
```

The digest identifies the pinned agent version. Prefix the lowercase hex SHA-256 of the compact UTF-8 JSON below with
`sha256:`. The array lists the model ID, system prompt or `null`, tools with their policies, MCP servers, skill count
and callable agent count.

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

After a lost reply, repeat the identical request while the grant and run remain current. The same occurrence returns the
same session with `"replayed": true`. Changing the request conflicts with that occurrence. A different occurrence can
start another paid session, even for the same run ID.

A missing or unauthorized credential returns HTTP 401. A host without this extension returns 404. Too many attempts
return 429. HTTP 409 can indicate a paused deployment (`paused`), a running session (`busy`) or an unavailable
environment (`environment_unavailable`). An unpriced model or disallowed MCP host returns 400.

#### Cancel an occurrence

With the same current authorization, send a `POST` to
`/api/v1/workspaces/:workspace_id/sessions/:session_id/exo-runs/cancel` with the original IDs.

```json
{ "occurrence_id": "45e63425-80b5-4999-b343-117e50136d04", "run_id": "d0b529c2-adfa-48ca-87cb-eb0452f369fe" }
```

A successful cancellation returns HTTP 200 with `{"cancelled":true}`, even on retry or before the start arrives. It
blocks further provider calls and vault access for that occurrence. mechane also tries to interrupt the session.
Cancellation cannot undo work already dispatched.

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
