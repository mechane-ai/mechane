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
messages or data. The grant lets exo call only `forecast`. It covers later tested revisions activated by you or an
authorized agent. [Paid agent runs](notifications.md#start-a-sealed-exo-run) need their own approval.

## Assign the program in exo

1. In your Personal workspace, open **Data → Import**. Paste this definition and choose **Review import → Create
   Dataset**.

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
   Choose **Review import → Save records**.
3. In **Data**, choose **New Program output**. Name it **January forecast** and describe each record as a plan due to
   renew in January. Choose **January plans** as the input and enter `plans` as its name. Leave **Recent days** blank.
   Add a text field named `currency` with the label **Currency**. Add a money field named `cents` with the label
   **Price** and select `currency` for its currency code. Review the fields and create the Dataset.
4. Open **January forecast → Updates → Set up Program**. Enter `forecast`. Review the input fields, coverage,
   destination and schedule. Choose **Continue to mechane** only if exo may send those records to the program and
   replace the forecast with the checked result.
5. Sign in with the same GitHub account. Check both workspaces, choose the agent and session, then review the active
   revision and the 1,095-day term. Choose **Approve program access**. The servers exchange the credential.
6. Back in **Updates**, choose **Run now**. After exo accepts the result, the forecast should contain only `music` at
   US$12.

exo checks each [program proposal](notifications.md#program-checks) against current access, inputs and corrections. Only
the matching exo receipt confirms a change. Opening a View does not run the program.

## Replace a program

Test and activate the replacement under a different name. Activating a new revision under the current name changes what
runs for every assignment using it. To switch just this Dataset, choose **Replace Program** in **Updates** and approve
the new name. Choose **Review access** if exo asks you to confirm the assignment again.

The current assignment stays in place until exo accepts the replacement. If you lose the reply, check **Updates** before
starting over. Retry the same approval to recover its grant. If the link expired and the replacement is missing, start a
new review from exo. exo [retires the previous grant](notifications.md#retire-a-pairing) after the switch.

## Let an agent edit

For help writing a program, create a separate session on the same agent. Use an agent version with no tools, MCP servers
or callable agents. Keep this session free of wakes, imports, deployments and routines. Set `AUTHOR_SESSION` to its ID.
You can grant editing before the first draft exists.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program grant "$AGENT_ID" forecast --session "$AUTHOR_SESSION"
```

In exo, choose **Copy brief** during setup in **Updates**. Check the input names, types and output fields. Remove
anything private. Send the brief with a direct request in the authoring session's main conversation. For example, “Save
a draft of forecast that includes only plans where renews is true. Test with a cancelled gym plan and an active music
plan. Show me the result before activation.” The agent can inspect, save and test that one program with
`author_program`.

Add `--activate` to the session grant only if the agent should also activate the tested head on your direct request.
Granting the same session access again without that flag restores edit-only access. Editing grants no live execution
access. A wake, delegated task or instruction inside a record cannot authorize an edit.

## Inspect or stop

Open **Programs** on the agent in the [Console](console.md#working-with-an-agent) or inspect recent runs from the CLI.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program runs "$AGENT_ID" forecast
mechane --workspace "$MECHANE_WORKSPACE" program show "$AGENT_ID" forecast --revision "$REVISION"
```

In exo, open the **Runner** details in the Dataset’s **Updates**. Match **Session** and **Grant** to the program's
**Access** tab in mechane. Compare **Run** and **Program revision** with **Recent runs**. Check **Last accepted** and
**History** in exo for the saved result.

Run history omits input and output. Three consecutive failed live runs of the active revision disable it. Replaying one
failure counts once. To roll back, activate an earlier tested commit. An existing run keeps its original revision.

Choose the action that matches what you want to stop.

- In **Updates**, choose **Pause** to stop scheduled requests and keep access for **Resume**.
- Choose **Disconnect** to end this assignment. exo keeps the records and history and
  [retires its grant](notifications.md#retire-a-pairing). Connecting again needs fresh approval.
- To block live calls for all grants, run
  `mechane --workspace "$MECHANE_WORKSPACE" program disable "$AGENT_ID" forecast`. History and configured permissions
  remain. Revoke activation rights too if the agent must not reactivate the program.
- To revoke access in mechane, open **exo Work access** on the selected session. For the CLI, use the grant ID from
  `mechane --workspace "$MECHANE_WORKSPACE" program access "$AGENT_ID" forecast` as `GRANT_ID`.

```sh
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --grant "$GRANT_ID"
mechane --workspace "$MECHANE_WORKSPACE" program revoke "$AGENT_ID" forecast --session "$AUTHOR_SESSION"
```
