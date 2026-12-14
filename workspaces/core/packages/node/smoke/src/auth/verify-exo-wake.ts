import type Anthropic from '@anthropic-ai/sdk';
import {
  catalog,
  EXO_WAKE_LONG_GRANT_DAYS,
  EXO_WAKE_SHORT_GRANT_DAYS,
  ExoWakeRequestStatus,
  KeyMetadata,
  TOKEN_RANDOM_BYTES,
  TokenPrefix,
  TYPED_CODE_FIELD,
} from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import type { ManagedSessionId, WorkspaceId } from '@mechane/records';
import {
  approveAndClaimKey,
  assertDayLongApproval,
  requireFixtures,
  runCli,
  startApproval,
  waitFor,
} from '@mechane/testing';
import type { Account, ScenarioInput } from '@mechane/testing';
import { DateTime, Duration, Redacted, Result, Schema } from 'effect';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { verifyWakeReviewClient } from './verify-wake-review-client.ts';

type Fixture = Pick<ScenarioInput, 'stack'> & {
  readonly owner: Account;
  readonly member: Account;
  readonly workspaceId: WorkspaceId;
  readonly sessionId: ManagedSessionId;
  readonly managed: Anthropic;
  readonly sharingToken: string;
};

function output<S extends Schema.Codec<unknown, unknown>>(schema: S, text: string): S['Type'] {
  const decoded = Schema.decodeUnknownResult(Schema.fromJsonString(schema))(text);

  assert.ok(Result.isSuccess(decoded), 'The wake authorization response did not match its schema');

  return decoded.success;
}

function encodeBody(body: object | undefined) {
  if (body === undefined) {
    return null;
  }

  return JSON.stringify(body);
}

async function verifyWakeRequest(
  { stack, owner, member, workspaceId, sessionId, sharingToken }: Fixture,
  credentials: URL,
  jsonHeaders: Readonly<Record<string, string>>,
) {
  const path = credentials.pathname.replace(/\/credentials$/u, '/requests');
  const credential = TokenPrefix.ExoWake + randomBytes(TOKEN_RANDOM_BYTES).toString('base64url');
  const tokenHash = createHash('sha256').update(credential).digest('hex');

  async function keyRequest(
    pathname: string,
    key: string,
    { method = HttpMethod.Get, body }: { readonly method?: HttpMethod; readonly body?: object } = {},
  ) {
    return await fetch(new URL(pathname, stack.origin), {
      method,
      headers: { ...jsonHeaders, [HttpHeader.Authorization]: `Bearer ${key}` },
      body: encodeBody(body),
    });
  }

  async function status(response: Response, expected: number) {
    await response.body?.cancel();
    assert.equal(response.status, expected);
  }

  async function list() {
    const result = await owner.browser.request({ url: credentials });

    assert.equal(result.status, HttpStatusCode.Ok);

    return output(catalog.listExoWakes.output, result.text).items;
  }

  async function start(key: string, hash = tokenHash, grantDays?: ExoWakeGrantDays) {
    return await keyRequest(path, key, { method: HttpMethod.Post, body: { token_hash: hash, grant_days: grantDays } });
  }

  function otherHash() {
    return randomBytes(TOKEN_RANDOM_BYTES).toString('hex');
  }

  await status(await start(member.token), HttpStatusCode.Forbidden);

  const approval = await startApproval({ stack, name: 'wake authorization boundary' });
  const page = await owner.browser.request({ url: approval.verificationUrl });
  const review = await owner.browser.submit({ page, fields: { [TYPED_CODE_FIELD]: approval.userCode } });
  const named = await approveAndClaimKey({ stack, approval, browser: owner.browser, review });

  try {
    await status(await start(Redacted.value(named.token), otherHash()), HttpStatusCode.Unauthorized);
  } finally {
    await runCli({ stack, account: owner, args: ['key', 'revoke', named.key.id], schema: KeyMetadata });
  }

  const before = await list();
  const digestOfSharingToken = createHash('sha256').update(sharingToken).digest('hex');
  const alias = await start(owner.token, digestOfSharingToken);

  assert.equal(alias.status, HttpStatusCode.Ok);

  const aliasRequest = output(catalog.requestExoWake.output, await alias.text());
  const startedAt = DateTime.nowUnsafe();
  const started = await start(owner.token);

  assert.equal(started.status, HttpStatusCode.Ok);

  const request = output(catalog.requestExoWake.output, await started.text());

  assertDayLongApproval({ startedAt, expiresAt: request.expiresAt });

  const retried = await start(owner.token);

  assert.equal(retried.status, HttpStatusCode.Ok);
  assert.equal(request.grantDays, EXO_WAKE_SHORT_GRANT_DAYS);
  assert.deepEqual(output(catalog.requestExoWake.output, await retried.text()), request);
  await status(await start(owner.token, tokenHash, EXO_WAKE_LONG_GRANT_DAYS), HttpStatusCode.Conflict);

  const requestPath = `${path}/${request.requestId}`;
  const approvePath = `${requestPath}/approve`;

  async function browserApprove(account: Account, pathname = approvePath, grantDays?: ExoWakeGrantDays) {
    return await account.browser.request({
      url: new URL(pathname, stack.origin),
      method: HttpMethod.Post,
      headers: jsonHeaders,
      body: JSON.stringify({ grant_days: grantDays }),
    });
  }

  const approvedAlias = await browserApprove(owner, `${path}/${aliasRequest.requestId}/approve`);

  assert.equal(approvedAlias.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.approveExoWakeRequest.output, approvedAlias.text).status, ExoWakeRequestStatus.Approved);

  const wakePath = path.replace(/\/requests$/u, '');
  const unapprovedWake = { occurrence_id: randomUUID(), run_id: randomUUID() };

  try {
    await status(
      await keyRequest(wakePath, sharingToken, { method: HttpMethod.Post, body: unapprovedWake }),
      HttpStatusCode.Unauthorized,
    );
  } finally {
    const revokedAlias = await owner.browser.request({
      url: new URL(`${credentials.pathname}/${aliasRequest.requestId}`, stack.origin),
      method: HttpMethod.Delete,
      headers: jsonHeaders,
      body: '{}',
    });

    assert.equal(revokedAlias.status, HttpStatusCode.Ok);
  }

  const observed = await owner.browser.request({ url: new URL(requestPath, stack.origin) });

  assert.equal(observed.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.getExoWakeRequest.output, observed.text).status, ExoWakeRequestStatus.Pending);
  await status(
    await keyRequest(approvePath, owner.token, { method: HttpMethod.Post, body: {} }),
    HttpStatusCode.Unauthorized,
  );

  const wrongSession = await browserApprove(owner, approvePath.replace(sessionId, 'sesn_foreign'));

  assert.equal(wrongSession.status, HttpStatusCode.BadRequest);

  const memberPath = catalog.setWorkspaceMember.path
    .replace(':workspace_id', workspaceId)
    .replace(':principal_id', member.principalId);

  async function setMemberRole(role: 'owner' | 'member') {
    await status(
      await keyRequest(memberPath, owner.token, { method: HttpMethod.Put, body: { role } }),
      HttpStatusCode.Ok,
    );
  }

  await setMemberRole('owner');

  try {
    const wrongOwner = await browserApprove(member);

    assert.equal(wrongOwner.status, HttpStatusCode.BadRequest);

    const startedByMember = await start(member.token, otherHash());

    assert.equal(startedByMember.status, HttpStatusCode.Ok);

    const stale = output(catalog.requestExoWake.output, await startedByMember.text());

    await setMemberRole('member');
    await setMemberRole('owner');

    const expired = await browserApprove(member, `${path}/${stale.requestId}/approve`);

    assert.equal(expired.status, HttpStatusCode.Ok);
    assert.equal(output(catalog.approveExoWakeRequest.output, expired.text).status, ExoWakeRequestStatus.Expired);
  } finally {
    await setMemberRole('member');
  }

  const pending = await keyRequest(requestPath, owner.token);

  assert.equal(pending.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.getExoWakeRequest.output, await pending.text()).status, ExoWakeRequestStatus.Pending);

  const wrongDuration = await browserApprove(owner, approvePath, EXO_WAKE_LONG_GRANT_DAYS);

  assert.equal(wrongDuration.status, HttpStatusCode.Conflict);
  assert.deepEqual(await list(), before);
  await status(
    await keyRequest(wakePath, credential, { method: HttpMethod.Post, body: unapprovedWake }),
    HttpStatusCode.Unauthorized,
  );

  const approved = await browserApprove(owner);

  assert.equal(approved.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.approveExoWakeRequest.output, approved.text).status, ExoWakeRequestStatus.Approved);

  const afterApproval = await list();
  const replay = await browserApprove(owner);

  assert.equal(replay.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.approveExoWakeRequest.output, replay.text).status, ExoWakeRequestStatus.Approved);

  const after = await list();
  const grants = after.filter((grant) => !before.some((prior) => prior.grantId === grant.grantId));
  const grant = grants[0];

  assert.equal(grants.length, 1);
  assert.ok(grant !== undefined);
  assert.equal(grant.grantDays, EXO_WAKE_SHORT_GRANT_DAYS);
  assert.deepEqual(after, afterApproval);

  const polled = await keyRequest(requestPath, owner.token);

  assert.equal(polled.status, HttpStatusCode.Ok);
  assert.equal(output(catalog.getExoWakeRequest.output, await polled.text()).status, ExoWakeRequestStatus.Approved);

  return { grantId: grant.grantId, credential };
}

export async function verifyExoWake({ stack, owner, member, workspaceId, sessionId, managed, sharingToken }: Fixture) {
  const { origin } = stack;
  const path = catalog.sendExoWake.path.replace(':workspace_id', workspaceId).replace(':session_id', sessionId);
  const credentials = new URL(`${path}/credentials`, origin);
  const jsonHeaders = { [HttpHeader.Origin]: origin.origin, [HttpHeader.ContentType]: MediaType.Json };

  async function issue(account: Account, grantDays?: ExoWakeGrantDays) {
    return await account.browser.request({
      url: credentials,
      method: HttpMethod.Post,
      headers: jsonHeaders,
      body: JSON.stringify({ grant_days: grantDays }),
    });
  }

  const refused = await issue(member);

  assert.equal(refused.status, HttpStatusCode.Forbidden);

  const beforeIssue = DateTime.nowUnsafe();
  const issued = await issue(owner, EXO_WAKE_LONG_GRANT_DAYS);
  const afterIssue = DateTime.nowUnsafe();

  assert.equal(issued.status, HttpStatusCode.Ok);

  const longGrant = output(catalog.issueExoWake.output, issued.text);
  const duration = Duration.days(EXO_WAKE_LONG_GRANT_DAYS);
  const earliestExpiry = DateTime.addDuration(beforeIssue, duration);
  const latestExpiry = DateTime.addDuration(afterIssue, duration);

  assert.equal(longGrant.grantDays, EXO_WAKE_LONG_GRANT_DAYS);
  assert.ok(DateTime.isGreaterThanOrEqualTo(longGrant.expiresAt, earliestExpiry));
  assert.ok(DateTime.isLessThanOrEqualTo(longGrant.expiresAt, latestExpiry));

  const grant = await verifyWakeRequest(
    { stack, owner, member, workspaceId, sessionId, managed, sharingToken },
    credentials,
    jsonHeaders,
  );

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

  async function requestRenewal() {
    const credential = TokenPrefix.ExoWake + randomBytes(TOKEN_RANDOM_BYTES).toString('base64url');
    const tokenHash = createHash('sha256').update(credential).digest('hex');
    const renewal = { renew_grant_id: grant.grantId };

    const response = await fetch(new URL(path + '/requests', origin), {
      method: HttpMethod.Post,
      headers: { ...jsonHeaders, [HttpHeader.Authorization]: `Bearer ${owner.token}` },
      body: JSON.stringify({ token_hash: tokenHash, ...renewal }),
    });

    assert.equal(response.status, HttpStatusCode.Ok);

    const request = output(catalog.requestExoWake.output, await response.text());

    assert.equal(request.renewGrantId, grant.grantId);

    const url = new URL(`${path}/requests/${request.requestId}/approve`, origin);

    async function approve(body: object) {
      return await owner.browser.request({
        url,
        method: HttpMethod.Post,
        headers: jsonHeaders,
        body: JSON.stringify(body),
      });
    }

    return { approve, credential, renewal };
  }

  async function renew() {
    const { approve, credential, renewal } = await requestRenewal();
    const unconfirmed = await approve({});
    const approved = await approve(renewal);
    const replay = await approve(renewal);

    assert.equal(unconfirmed.status, HttpStatusCode.Conflict);
    assert.equal(approved.status, HttpStatusCode.Ok);
    assert.equal(replay.status, HttpStatusCode.Ok);

    const verified = await fetch(wakeUrl, { headers: { [HttpHeader.Authorization]: `Bearer ${credential}` } });

    assert.equal(verified.status, HttpStatusCode.Ok);
    assert.equal(output(catalog.inspectExoWake.output, await verified.text()).grantId, grant.grantId);

    return credential;
  }

  async function verifyDelivery() {
    await verifyWakeReviewClient({ stack, owner, member, workspaceId, sessionId });
    await checkStatus(await send(wakeUrl, sharingToken), HttpStatusCode.Unauthorized);
    await checkStatus(
      await send(new URL(path.replace(sessionId, 'sesn_foreign'), origin), grant.credential),
      HttpStatusCode.Unauthorized,
    );

    const marker = randomUUID();

    model.configure({ marker, replies: [{ text: 'Ready for work.', isHeld: true }] });
    await managed.beta.sessions.events.send(sessionId, {
      events: [{ type: 'user.message', content: [{ type: 'text', text: marker }] }],
    });

    async function reserveBusy() {
      await model.waitForCall({ marker, index: 0 });

      const pending = { occurrence_id: occurrenceId, grant_id: grant.grantId, status: 'pending' };

      const firstAttempt = await send(wakeUrl, grant.credential);

      assert.deepEqual(await firstAttempt.json(), pending);
      await checkStatus(await send(wakeUrl, longGrant.credential), HttpStatusCode.Conflict);

      const replacement = await renew();

      await checkStatus(await send(wakeUrl, grant.credential), HttpStatusCode.Unauthorized);
      const retry = await send(wakeUrl, replacement);

      assert.deepEqual(await retry.json(), pending);

      return replacement;
    }

    const renewed = await reserveBusy().finally(() => model.release({ marker, index: 0 }));

    await waitFor({
      name: 'the held session to accept its reserved wake',
      read: () => managed.beta.sessions.retrieve(sessionId),
      accept: (session) => session.status === 'idle',
    });

    const first = await send(wakeUrl, renewed);
    const admitted = output(catalog.sendExoWake.output, await first.text());

    assert.equal(first.status, HttpStatusCode.Ok);
    assert.equal(admitted.status, 'admitted');
    assert.equal(admitted.occurrenceId, occurrenceId);
    assert.equal(admitted.grantId, grant.grantId);
    assert.ok(admitted.admissionId);

    const stale = await requestRenewal();
    const replacement = await renew();
    const outdated = await stale.approve(stale.renewal);

    assert.equal(outdated.status, HttpStatusCode.Conflict);

    const replay = await send(wakeUrl, replacement);

    assert.equal(replay.status, HttpStatusCode.Ok);
    assert.deepEqual(output(catalog.sendExoWake.output, await replay.text()), admitted);
    await checkStatus(await send(wakeUrl, renewed), HttpStatusCode.Unauthorized);
    await checkStatus(await send(wakeUrl, replacement, randomUUID()), HttpStatusCode.Conflict);
    await checkStatus(await send(wakeUrl, longGrant.credential), HttpStatusCode.Conflict);

    await waitFor({
      name: 'the admitted wake to finish its fixture turn',
      read: () => managed.beta.sessions.retrieve(sessionId),
      accept: (session) => session.status === 'idle',
    });
    const events = await managed.beta.sessions.events.list(sessionId, { types: ['user.message'] });
    const wakes = events.data.filter((event) => JSON.stringify(event).includes(runId));
    const [wake] = wakes;

    assert.equal(wakes.length, 1);
    assert.equal(admitted.eventId, wake?.id);
    assert.ok(
      wake?.type === 'user.message' &&
        wake.content.some(
          (block) => block.type === 'text' && block.text.includes(`exo work run execute ${runId} --json`),
        ),
      'The admitted wake did not carry the exo Work execute command',
    );

    const pending = await requestRenewal();

    return { pending, replacement };
  }

  async function revoke() {
    const revoked = await owner.browser.request({
      url: revokeUrl,
      method: HttpMethod.Delete,
      headers: jsonHeaders,
      body: '{}',
    });

    assert.equal(revoked.status, HttpStatusCode.Ok);
    assert.deepEqual(JSON.parse(revoked.text), { revoked: true });

    const revokedOther = await owner.browser.request({
      url: new URL(`${credentials.pathname}/${longGrant.grantId}`, origin),
      method: HttpMethod.Delete,
      headers: jsonHeaders,
      body: '{}',
    });

    assert.equal(revokedOther.status, HttpStatusCode.Ok);
  }

  const { pending, replacement } = await verifyDelivery().finally(revoke);
  const afterRevocation = await pending.approve(pending.renewal);

  assert.equal(afterRevocation.status, HttpStatusCode.Conflict);
  await checkStatus(await send(wakeUrl, replacement), HttpStatusCode.Unauthorized);
}
