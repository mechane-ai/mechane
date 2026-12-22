# Maintain a Dataset with a program

Jo expects to spend US$36 on January renewals. She tells exo that her US$24 gym plan ended in December. A program
proposes just the US$12 music renewal. Once exo accepts that proposal, **Finance** and **Upcoming renewals** can both
read the corrected forecast. Changing the program leaves December's receipts alone.

Use a program for a calculation you can test with a known answer. exo chooses the inputs, schedules the run and decides
what to save. mechane runs the tested JavaScript revision in a fresh Worker. Even during startup, the code has no
network, credentials, model, host tools or state from a prior invocation.

## Test a forecast

This example uses a custom Dataset with one row per plan due in January. Each row says whether the plan will renew and
gives the price in US cents. Use synthetic examples and keep private records and credentials out of source, fixtures and
chat.

Save this module as `forecast.js`. The default function takes JSON and returns JSON. Source, input and output must each
fit in 64 KiB of UTF-8. Execution has a 100 ms CPU limit and a five-second timeout.

```js
export default function forecast({ records }) {
  return {
    records: records
      .filter(({ values }) => values.renews)
      .map(({ key, values }) => ({ key, values: { cents: values.cents }, inputs: [key] })),
  };
}
```

Save the corrected plans as `plans.json`.

```json
{
  "records": [
    { "key": "music", "values": { "renews": true, "cents": 1200 } },
    { "key": "gym", "values": { "renews": false, "cents": 2400 } }
  ]
}
```

Write the expected result in `expected.json` before running the test. Each proposal cites its source keys in `inputs`.
The output covers the whole forecast, so the gym drops out.

```json
{ "records": [{ "key": "music", "values": { "cents": 1200 }, "inputs": ["music"] }] }
```

Sign in as the workspace owner who created the agent. Set `MECHANE_WORKSPACE` and `AGENT_ID` to the mechane workspace
and managed agent IDs. Check the existing names before saving a new program.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program list "$AGENT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program save "$AGENT_ID" forecast --source forecast.js
mechane --workspace "$MECHANE_WORKSPACE" program show "$AGENT_ID" forecast
```

Saving advances the Git head and leaves the active revision alone. For an existing program, inspect it first and pass
`--parent "$HEAD_REVISION"` to `program save` with the head you reviewed. If the head changed, review the new source
before saving again.

Set `REVISION` to the full commit ID you want to test.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program test "$AGENT_ID" forecast \
  --revision "$REVISION" --input plans.json --expected expected.json
```

Check that the run completed and returned only music. A wrong answer or execution error returns `execution_failed`.
Retest older revisions that lack an expected answer. To use this revision for new runs, activate it explicitly.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program activate "$AGENT_ID" forecast --revision "$REVISION"
```

## Approve execution

Use your Personal workspace in mechane for live execution. Shared workspaces support editing and testing. On this agent,
create a session separate from any author session. Follow
[message wake setup](notifications.md#set-up-a-session-manually) to save a private wake file. Set `GRANT_ID` to the UUID
the CLI prints. A command or hosted import grant cannot run a program.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program grant "$AGENT_ID" forecast --grant "$GRANT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program access "$AGENT_ID" forecast
```

This lets the holder of that credential call `forecast` with supplied JSON. The grant follows the program name as you
activate new revisions. [Renewing the same grant](notifications.md#renew-the-same-wake-grant) replaces its credential
and preserves the permission. A different grant needs its own approval.

## Assign the program in exo

1. In your Personal workspace, open **Data → Import definition**. Paste this definition and choose **Review import →
   Create Dataset**.

   ```json
   {
     "kind": "manual",
     "name": "January plans",
     "description": "One plan per record, priced in US cents.",
     "fields": [
       { "name": "renews", "label": "Renews", "type": "boolean" },
       { "name": "cents", "label": "Price in US cents", "type": "number" }
     ]
   }
   ```

2. Choose **Add records**. Paste only the `records` array from `plans.json`, including the square brackets. Choose
   **Review import → Save records**. Open **Details** and copy the full **Dataset ID**, including `custom:`.
3. Return to **Data → Import definition**. Paste this definition and replace the entire `input` value with the ID you
   copied. Choose **Review import**, check that the input is **January plans**, then choose **Create Dataset**.

   ```json
   {
     "kind": "program",
     "name": "January forecast",
     "description": "Plans that renew in January.",
     "input": "custom:41070c54-88fb-4ac6-80ca-834e073c4a90",
     "fields": [{ "name": "cents", "label": "Price in US cents", "type": "number" }]
   }
   ```

4. On **January forecast**, choose **Details → Manage assignment → Assign program**. Enter `forecast`, upload the
   **mechane wake file** and enter the **Grant ID**. Check the input fields, destination, workspace and session.
5. Choose **Approve assignment** only if the program may read every record key and field value and replace all output
   records. Remove the local file once exo saves it.

exo checks for changes every 15 minutes. For an immediate check, open **January forecast** in **Maintenance** and choose
**Run now**. After exo accepts the result, the forecast should contain only `music` at 1,200 cents.

exo checks each [program proposal](notifications.md#program-checks) against current access, inputs and corrections. Only
the matching exo receipt confirms a change. Opening a View does not run the program.

After renewal, choose **Replace program** with the new file and the same grant ID. If exo shows **Review access**, open
it to check the assignment first.

## Let an agent edit

For help writing a program, create a separate session on the same agent. Use an agent version with no tools, MCP servers
or callable agents. Keep this session free of wakes, imports, deployments and routines. Set `AUTHOR_SESSION` to its ID.
You can grant editing before the first draft exists.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program grant "$AGENT_ID" forecast --session "$AUTHOR_SESSION"
```

Send a direct message in that session's main conversation. For example, “Save a draft of forecast that also excludes
paused plans. Test with a paused gym plan and an active music plan. Show me the result before activation.” The agent can
inspect, save and test that one program with `author_program`.

Add `--activate` to the session grant only if the agent should also activate the tested head on your direct request.
Granting the same session access again without that flag restores edit-only access. Editing grants no live execution
access. A wake, delegated task or instruction inside a record cannot authorize an edit.

## Inspect or stop

Open **Programs** on the agent in the [Console](console.md#working-with-an-agent) or inspect recent runs from the CLI.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program runs "$AGENT_ID" forecast
mechane --workspace "$MECHANE_WORKSPACE" program show "$AGENT_ID" forecast --revision "$REVISION"
```

In exo, open the assignment in **Maintenance** and choose **mechane program** under **Runner**. Match **Session** and
**Grant** to the program's **Access** tab in mechane. Compare **Run** and **Program revision** with **Recent runs**.
Check **Last accepted** and **Accepted snapshots** in exo for the saved result.

Run history omits input and output. Three consecutive failed live runs of the active revision disable it. Replaying one
failure counts once. To roll back, activate an earlier tested commit. An existing run keeps its original revision.

Choose the action that matches what you want to stop.

- To stop future requests, pause the assignment in exo under **Maintenance**.
- To block live calls for all grants, run
  `mechane --workspace "$MECHANE_WORKSPACE" program disable "$AGENT_ID" forecast`. History and configured permissions
  remain. Revoke activation rights too if the agent must not reactivate the program.
- To remove one permission, use the corresponding command below. Revoking program execution leaves other uses of the
  wake grant intact.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --grant "$GRANT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --session "$AUTHOR_SESSION"
```
