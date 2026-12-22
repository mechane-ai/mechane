# Maintain a Dataset with a program

Jo expects to spend US$36 on January renewals. She tells exo that her US$24 gym plan ended in December. A program
proposes just the US$12 music renewal. Once exo accepts that proposal, **Finance** and **Upcoming renewals** can both
read the corrected forecast. Changing the program leaves December's receipts alone.

Use a program for a calculation you can test with a known answer. exo chooses the inputs, schedules the run and decides
what to save. mechane runs the tested JavaScript revision in a fresh Worker. Even during startup, the code has no
network, credentials, model, host tools or state from a prior invocation.

## Test a forecast

This example uses a custom Dataset with one row per plan due in January. Each row says whether the plan will renew and
gives the price in cents with its currency. Use synthetic examples and keep private records and credentials out of
source, fixtures and chat.

Save this module as `forecast.js`. The default function takes JSON and returns JSON. Source, input and output must each
fit in 64 KiB of UTF-8. Execution has a 100 ms CPU limit and a five-second timeout.

```js
export default function forecast({ inputs }) {
  return {
    records: inputs.plans.records
      .filter(({ values }) => values.renews)
      .map(({ key, values }) => ({
        key,
        values: { cents: values.cents, currency: values.currency },
        inputs: [{ name: 'plans', key }],
      })),
  };
}
```

Save the corrected plans as `plans.json`.

```json
{
  "inputs": {
    "plans": {
      "records": [
        { "key": "music", "values": { "renews": true, "cents": 1200, "currency": "USD" } },
        { "key": "gym", "values": { "renews": false, "cents": 2400, "currency": "USD" } }
      ]
    }
  }
}
```

Write the expected result in `expected.json` before running the test. Each proposed record cites the input name and
record key behind it. The output covers the whole forecast, so the gym drops out.

```json
{
  "records": [
    { "key": "music", "values": { "cents": 1200, "currency": "USD" }, "inputs": [{ "name": "plans", "key": "music" }] }
  ]
}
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

Use your Personal workspace in mechane for live execution. Shared workspaces support editing and testing. Start a
session on the agent you created, separate from any author or import session. You can reuse an existing session.

Start the approval from the Dataset in exo. You choose the session in mechane. It identifies the agent without receiving
messages or data. The grant lets exo call only `forecast` and follows the tested revisions you activate under that name.
[Paid agent runs](notifications.md#start-a-sealed-exo-run) need their own approval.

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
       { "name": "cents", "label": "Price", "type": "money", "currencyField": "currency" },
       { "name": "currency", "label": "Currency", "type": "text" }
     ]
   }
   ```

2. Choose **Add records**. Paste only the `inputs.plans.records` array from `plans.json`, including the square brackets.
   Choose **Review import → Save records**. Open **Details** and copy the full **Dataset ID**, including `custom:`.
3. Return to **Data → Import definition**. Paste this definition and replace the example `id` with the ID you copied.
   Choose **Review import**, check that the input is **January plans**, then choose **Create Dataset**.

   ```json
   {
     "kind": "program",
     "name": "January forecast",
     "description": "Plans that renew in January.",
     "inputs": [{ "name": "plans", "id": "custom:41070c54-88fb-4ac6-80ca-834e073c4a90" }],
     "fields": [
       { "name": "cents", "label": "Price", "type": "money", "currencyField": "currency" },
       { "name": "currency", "label": "Currency", "type": "text" }
     ]
   }
   ```

4. Open **January forecast → Updates → Assign program**. Enter `forecast`. Review the input fields, coverage,
   destination and schedule. Choose **Continue to mechane** only if exo may send those records to the program and
   replace the forecast with the checked result.
5. Sign in with the same GitHub account. Check both workspaces, choose the agent and session, then review the active
   revision and the 1,095-day term. Choose **Approve program access**. The servers exchange the credential.
6. Back in **Updates**, choose **Run now**. After exo accepts the result, the forecast should contain only `music` at
   US$12.

exo checks each [program proposal](notifications.md#program-checks) against current access, inputs and corrections. Only
the matching exo receipt confirms a change. Opening a View does not run the program.

If the connection fails, retry the same approval. After it expires, start again in exo. Choose **Replace program** to
change the assignment or **Review access** if exo asks you to confirm it again.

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

In exo, open the Dataset’s **Updates** and choose **mechane program** under **Runner**. Match **Session** and **Grant**
to the program's **Access** tab in mechane. Compare **Run** and **Program revision** with **Recent runs**. Check **Last
accepted** and **Accepted snapshots** in exo for the saved result.

Run history omits input and output. Three consecutive failed live runs of the active revision disable it. Replaying one
failure counts once. To roll back, activate an earlier tested commit. An existing run keeps its original revision.

Choose the action that matches what you want to stop.

- To stop future requests, pause the assignment in **Updates**.
- To block live calls for all grants, run
  `mechane --workspace "$MECHANE_WORKSPACE" program disable "$AGENT_ID" forecast`. History and configured permissions
  remain. Revoke activation rights too if the agent must not reactivate the program.
- To revoke access in mechane, open **exo Work access** on the selected session. For the CLI, use the grant ID from
  `mechane --workspace "$MECHANE_WORKSPACE" program access "$AGENT_ID" forecast` as `GRANT_ID`.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --grant "$GRANT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --session "$AUTHOR_SESSION"
```
