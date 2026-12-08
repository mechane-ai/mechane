import type Anthropic from '@anthropic-ai/sdk';
import { catalog } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import type { ManagedSessionId, WorkspaceId } from '@mechane/records';
import { requireFixtures, waitFor } from '@mechane/testing';
import type { Account, ScenarioInput } from '@mechane/testing';
import { Schema } from 'effect';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

type Fixture = Pick<ScenarioInput, 'stack'> & {
  readonly owner: Account;
  readonly member: Account;
  readonly workspaceId: WorkspaceId;
  readonly sessionId: ManagedSessionId;
  readonly managed: Anthropic;
  readonly sharingToken: string;
};

export async function verifyExoWake({ stack, owner, member, workspaceId, sessionId, managed, sharingToken }: Fixture) {
  const { origin } = stack;
  const path = catalog.sendExoWake.path.replace(':workspace_id', workspaceId).replace(':session_id', sessionId);
  const credentials = new URL(`${path}/credentials`, origin);
  const jsonHeaders = { [HttpHeader.Origin]: origin.origin, [HttpHeader.ContentType]: MediaType.Json };

  async function issue(account: Account) {
    return await account.browser.request({
      url: credentials,
      method: HttpMethod.Post,
      headers: jsonHeaders,
      body: '{}',
    });
  }

  const refused = await issue(member);

  assert.equal(refused.status, HttpStatusCode.Forbidden);

  const issued = await issue(owner);

  assert.equal(issued.status, HttpStatusCode.Ok);

  const issuedGrant = Schema.fromJsonString(catalog.issueExoWake.output);
  const grant = Schema.decodeUnknownSync(issuedGrant)(issued.text);
  const occurrenceId = randomUUID();
  const runId = randomUUID();
  const { model } = requireFixtures(stack);

  model.configure({ marker: runId, replies: [{ text: 'Received the exo work run.' }] });

  async function send(url: URL, token: string, workRunId = runId) {
    return await fetch(url, {
      method: HttpMethod.Post,
      headers: { [HttpHeader.Authorization]: `Bearer ${token}`, [HttpHeader.ContentType]: MediaType.Json },
      body: JSON.stringify({ occurrence_id: occurrenceId, run_id: workRunId }),
    });
  }

  async function checkStatus(response: Response, status: number) {
    await response.body?.cancel();
    assert.equal(response.status, status);
  }

  const wakeUrl = new URL(path, origin);
  const revokeUrl = new URL(`${credentials.pathname}/${grant.grantId}`, origin);

  try {
    await checkStatus(await send(wakeUrl, sharingToken), HttpStatusCode.Unauthorized);
    await checkStatus(
      await send(new URL(path.replace(sessionId, 'sesn_foreign'), origin), grant.credential),
      HttpStatusCode.Unauthorized,
    );

    for (const attempt of ['first delivery', 'receipt replay']) {
      const receipt = await send(wakeUrl, grant.credential);

      assert.equal(receipt.status, HttpStatusCode.Ok, attempt);
      assert.deepEqual(await receipt.json(), { occurrence_id: occurrenceId, status: 'admitted' });
    }

    await checkStatus(await send(wakeUrl, grant.credential, randomUUID()), HttpStatusCode.Conflict);

    const events = await managed.beta.sessions.events.list(sessionId, { types: ['user.message'] });

    assert.equal(events.data.filter((event) => JSON.stringify(event).includes(runId)).length, 1);
    await waitFor({
      name: 'the admitted wake to finish its fixture turn',
      read: () => managed.beta.sessions.retrieve(sessionId),
      accept: (session) => session.status === 'idle',
    });
  } finally {
    const revoked = await owner.browser.request({
      url: revokeUrl,
      method: HttpMethod.Delete,
      headers: jsonHeaders,
      body: '{}',
    });

    assert.equal(revoked.status, HttpStatusCode.Ok);
    assert.deepEqual(JSON.parse(revoked.text), { revoked: true });
  }

  await checkStatus(await send(wakeUrl, grant.credential), HttpStatusCode.Unauthorized);
}
