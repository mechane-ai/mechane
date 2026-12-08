import {
  catalog,
  EXO_WAKE_LONG_GRANT_DAYS,
  ExoWakeRequestStatus,
  KeyMetadata,
  TOKEN_RANDOM_BYTES,
} from '@mechane/protocol';
import {
  HttpHeader,
  HttpMethod,
  HttpStatusCode,
  ManagedSessionId,
  MediaType,
  wireStruct,
  WorkspaceId,
} from '@mechane/records';
import { assertDayLongApproval, createAccount, runCli, startCli } from '@mechane/testing';
import type { Account, ScenarioInput } from '@mechane/testing';
import { DateTime, Duration, Schema } from 'effect';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { access, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

const Profile = Schema.fromJsonString(Schema.Struct({ credential: Schema.NonEmptyString }));

const ReviewDisplay = wireStruct({
  fields: {
    origin: Schema.String,
    request: catalog.getReviewClientRequest.output,
    sessionId: ManagedSessionId,
    workspaceId: WorkspaceId,
  },
});

const PUBLIC_FILE_PERMISSION_RANGE = 0o100;
const PAIRED_REVIEW_LIFETIME_DAYS = 1095;
type Review = typeof catalog.getReviewClientRequest.output.Type;

type Fixture = Pick<ScenarioInput, 'stack'> & {
  readonly owner: Account;
  readonly member: Account;
  readonly workspaceId: WorkspaceId;
  readonly sessionId: ManagedSessionId;
};

type Request = { readonly url: URL; readonly method?: HttpMethod; readonly bearer: string; readonly body?: object };

async function request({ url, method = HttpMethod.Get, bearer, body }: Request) {
  return await fetch(url, {
    method,
    headers: { [HttpHeader.Authorization]: `Bearer ${bearer}`, [HttpHeader.ContentType]: MediaType.Json },
    body: JSON.stringify(body),
  });
}

async function assertStatus(response: Response, expected: number) {
  await response.body?.cancel();
  assert.equal(response.status, expected);
}

async function pairReviewClient({ stack, owner, member, workspaceId, sessionId }: Fixture) {
  const reviewFile = join(owner.configurationRoot, 'wake-review.json');

  const args = ['session', 'wake-review-pair', sessionId, '--workspace', workspaceId, '--review-file', reviewFile];
  const startedAt = DateTime.nowUnsafe();
  const pairing = startCli({ stack, account: owner, args });

  const headers = { [HttpHeader.Origin]: stack.origin.origin, [HttpHeader.ContentType]: MediaType.Json };

  const memberPath = catalog.setWorkspaceMember.path
    .replace(':workspace_id', workspaceId)
    .replace(':principal_id', member.principalId);

  const memberUrl = new URL(memberPath, stack.origin);

  async function setMemberRole(role: 'owner' | 'member') {
    const response = await request({ url: memberUrl, method: HttpMethod.Put, bearer: owner.token, body: { role } });

    await assertStatus(response, HttpStatusCode.Ok);
  }

  try {
    const { url, userCode } = await pairing.waitForApproval();
    const pairId = url.searchParams.get('wakeReviewPair');

    assert.equal(url.origin, stack.origin.origin);
    assert.ok(pairId !== null);

    const pairPath = catalog.getReviewClientPair.path
      .replace(':workspace_id', workspaceId)
      .replace(':session_id', sessionId)
      .replace(':pair_id', pairId);

    const pairUrl = new URL(pairPath, stack.origin);
    const approvalUrl = new URL(`${pairPath}/approve`, stack.origin);
    const body = JSON.stringify({ user_code: userCode });
    const requested = await owner.browser.request({ url: pairUrl });

    assert.equal(requested.status, HttpStatusCode.Ok);

    const details = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.getReviewClientPair.output))(requested.text);

    assert.equal(details.status, 'pending');
    assert.equal(details.userCode, userCode);
    assertDayLongApproval({ startedAt, expiresAt: details.expiresAt });

    await pairing.stop();
    await assertStatus(
      await request({ url: approvalUrl, method: HttpMethod.Post, bearer: owner.token, body: { user_code: userCode } }),
      HttpStatusCode.Unauthorized,
    );

    await setMemberRole('owner');

    try {
      const otherOwner = await member.browser.request({ url: approvalUrl, method: HttpMethod.Post, headers, body });

      assert.equal(otherOwner.status, HttpStatusCode.BadRequest);
    } finally {
      await setMemberRole('member');
    }

    const beforeApproval = DateTime.nowUnsafe();
    const consent = await owner.browser.request({ url: approvalUrl, method: HttpMethod.Post, headers, body });
    const afterApproval = DateTime.nowUnsafe();

    assert.equal(consent.status, HttpStatusCode.Ok);

    const active = await owner.browser.request({ url: pairUrl });

    assert.equal(active.status, HttpStatusCode.Ok);

    const activeDetails = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.getReviewClientPair.output))(
      active.text,
    );

    const lifetime = Duration.days(PAIRED_REVIEW_LIFETIME_DAYS);
    const earliestExpiry = DateTime.addDuration(beforeApproval, lifetime);
    const latestExpiry = DateTime.addDuration(afterApproval, lifetime);

    assert.equal(activeDetails.status, 'paired');
    assert.equal(activeDetails.userCode, undefined);
    assert.ok(DateTime.isGreaterThanOrEqualTo(activeDetails.expiresAt, earliestExpiry));
    assert.ok(DateTime.isLessThanOrEqualTo(activeDetails.expiresAt, latestExpiry));

    const listPath = catalog.listReviewClientPairs.path
      .replace(':workspace_id', workspaceId)
      .replace(':session_id', sessionId);

    const listUrl = new URL(listPath, stack.origin);
    const listed = await owner.browser.request({ url: listUrl });

    assert.equal(listed.status, HttpStatusCode.Ok);

    const activePairs = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.listReviewClientPairs.output))(
      listed.text,
    );

    assert.deepEqual(activePairs.items, [{ pairId, expiresAt: activeDetails.expiresAt }]);

    const resumed = startCli({ stack, account: owner, args });
    const paired = await resumed.finished;

    assert.equal(paired.status, 0, 'The CLI could not resume the approved review profile');

    const permissions = await stat(reviewFile);

    assert.equal(permissions.mode % PUBLIC_FILE_PERMISSION_RANGE, 0);

    const profileText = await readFile(reviewFile, 'utf8');
    const { credential } = Schema.decodeUnknownSync(Profile)(profileText);

    assert.ok(!paired.stdout.includes(credential) && !paired.stderr.includes(credential));

    return { credential, reviewFile, pairUrl, listUrl, headers, agentId: details.agentId };
  } finally {
    await pairing.stop();
  }
}

export async function verifyWakeReviewClient(fixture: Fixture) {
  const { stack, owner, workspaceId, sessionId } = fixture;
  const { credential, reviewFile, pairUrl, listUrl, headers, agentId } = await pairReviewClient(fixture);

  function target(path: string) {
    return new URL(path.replace(':workspace_id', workspaceId).replace(':session_id', sessionId), stack.origin);
  }

  async function startRequest(account: Account) {
    const tokenHash = randomBytes(TOKEN_RANDOM_BYTES).toString('hex');

    const started = await request({
      url: target(catalog.requestExoWake.path),
      method: HttpMethod.Post,
      bearer: account.token,
      body: { token_hash: tokenHash, grant_days: EXO_WAKE_LONG_GRANT_DAYS },
    });

    assert.equal(started.status, HttpStatusCode.Ok);

    const receipt = await started.json();

    return Schema.decodeUnknownSync(catalog.requestExoWake.output)(receipt);
  }

  async function listGrants() {
    const listed = await owner.browser.request({ url: target(catalog.listExoWakes.path) });

    assert.equal(listed.status, HttpStatusCode.Ok);

    const result = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.listExoWakes.output))(listed.text);

    return result.items;
  }

  const requester = await createAccount({ stack, login: owner.login });
  const targetFile = join(owner.configurationRoot, 'interrupted-wake.json');
  const draftFile = `${targetFile}.pending`;

  const wakeArgs = [
    'session',
    'wake-authorize',
    sessionId,
    '--workspace',
    workspaceId,
    '--target-file',
    targetFile,
    '--grant-days',
    String(EXO_WAKE_LONG_GRANT_DAYS),
  ];

  const startedWake = startCli({ stack, account: owner, args: wakeArgs });
  const wakeNotice = await startedWake.waitForWakeApproval();

  await startedWake.stop();
  await assert.rejects(access(targetFile));

  const draftText = await readFile(draftFile, 'utf8');
  const wakeDraft = Schema.decodeUnknownSync(Profile)(draftText);
  const draftStatus = await stat(draftFile);
  const wakeRequestId = wakeNotice.searchParams.get('wakeRequest');

  assert.equal(draftStatus.mode % PUBLIC_FILE_PERMISSION_RANGE, 0);
  assert.ok(typeof wakeRequestId === 'string');

  const originalRequest = catalog.getExoWakeRequest.path.replace(':request_id', wakeRequestId);
  const startedRequest = await request({ url: target(originalRequest), bearer: owner.token });

  assert.equal(startedRequest.status, HttpStatusCode.Ok);

  const requested = Schema.decodeUnknownSync(catalog.getExoWakeRequest.output)(await startedRequest.json());
  const other = await startRequest(requester);
  const toDeny = await startRequest(owner);
  const readPath = catalog.getReviewClientRequest.path.replace(':request_id', requested.requestId);
  const otherDecision = catalog.decideReviewClientRequest.path.replace(':request_id', other.requestId);
  const exactDecision = catalog.decideReviewClientRequest.path.replace(':request_id', requested.requestId);
  const cliScope = ['--review-file', reviewFile];
  const reviewAccount = { configurationRoot: join(owner.configurationRoot, 'review-only') };

  async function decide(decision: string, review: Review) {
    return await runCli({
      stack,
      account: reviewAccount,
      args: ['session', 'wake-decide', sessionId, review.requestId, ...cliScope, '--decision', decision],
      schema: catalog.decideReviewClientRequest.output,
      inputText: review.reviewHandle,
    });
  }

  async function startPendingPair() {
    const started = await request({
      url: target(catalog.startReviewClientPair.path),
      method: HttpMethod.Post,
      bearer: requester.token,
      body: {},
    });

    assert.equal(started.status, HttpStatusCode.Ok);

    const body = await started.json();

    return Schema.decodeUnknownSync(catalog.startReviewClientPair.output)(body);
  }

  try {
    const before = await listGrants();

    await assertStatus(await request({ url: target(readPath), bearer: owner.token }), HttpStatusCode.Unauthorized);
    await assertStatus(
      await request({ url: target(catalog.listExoWakes.path), bearer: credential }),
      HttpStatusCode.Unauthorized,
    );
    await assertStatus(
      await request({ url: target(readPath.replace(':session_id', 'sesn_foreign')), bearer: credential }),
      HttpStatusCode.Unauthorized,
    );

    const display = await runCli({
      stack,
      account: reviewAccount,
      args: ['session', 'wake-review', sessionId, requested.requestId, ...cliScope],
      schema: ReviewDisplay,
    });

    const reviewed = display.request;

    assert.equal(display.origin, stack.origin.origin);
    assert.equal(display.workspaceId, workspaceId);
    assert.equal(display.sessionId, sessionId);
    assert.equal(reviewed.requestId, requested.requestId);
    assert.equal(reviewed.agentId, agentId);
    assert.equal(reviewed.grantDays, EXO_WAKE_LONG_GRANT_DAYS);
    assert.deepEqual(reviewed.expiresAt, requested.expiresAt);
    assert.equal(reviewed.status, ExoWakeRequestStatus.Pending);
    assert.deepEqual(await listGrants(), before);

    const body = { review_handle: reviewed.reviewHandle, decision: 'approve' };

    await assertStatus(
      await request({ url: target(otherDecision), method: HttpMethod.Post, bearer: credential, body }),
      HttpStatusCode.BadRequest,
    );
    await assertStatus(
      await request({ url: target(exactDecision), method: HttpMethod.Post, bearer: owner.token, body }),
      HttpStatusCode.Unauthorized,
    );

    const otherRead = catalog.getReviewClientRequest.path.replace(':request_id', other.requestId);
    const otherReviewed = await request({ url: target(otherRead), bearer: credential });

    assert.equal(otherReviewed.status, HttpStatusCode.Ok);

    const otherDisplay = Schema.decodeUnknownSync(catalog.getReviewClientRequest.output)(await otherReviewed.json());

    assert.equal(otherDisplay.status, ExoWakeRequestStatus.Pending);

    const pendingPair = await startPendingPair();
    const pendingPairPoll = catalog.pollReviewClientPair.path.replace(':pair_id', pendingPair.pairId);

    const pollBody = Schema.encodeSync(Schema.fromJsonString(catalog.pollReviewClientPair.body))({
      deviceCode: pendingPair.deviceCode,
    });

    const pollUrl = target(pendingPairPoll);
    const poll = await fetch(pollUrl, { method: HttpMethod.Post, headers, body: pollBody });

    assert.equal(poll.status, HttpStatusCode.Ok);

    const pollResult = await poll.json();
    const beforeRevocation = Schema.decodeUnknownSync(catalog.pollReviewClientPair.output)(pollResult);

    assert.equal(beforeRevocation.status, 'pending');
    assert.equal(beforeRevocation.credential, undefined);

    await runCli({ stack, account: owner, args: ['key', 'revoke', requester.keyId], schema: KeyMetadata });

    const pendingPairPath = catalog.approveReviewClientPair.path.replace(':pair_id', pendingPair.pairId);

    const refusedPair = await owner.browser.request({
      url: target(pendingPairPath),
      method: HttpMethod.Post,
      headers,
      body: JSON.stringify({ user_code: pendingPair.userCode }),
    });

    assert.equal(refusedPair.status, HttpStatusCode.BadRequest);

    const revokedPoll = await fetch(pollUrl, { method: HttpMethod.Post, headers, body: pollBody });

    await assertStatus(revokedPoll, HttpStatusCode.Unauthorized);

    const expired = await request({
      url: target(otherDecision),
      method: HttpMethod.Post,
      bearer: credential,
      body: { ...body, review_handle: otherDisplay.reviewHandle },
    });

    assert.equal(expired.status, HttpStatusCode.Ok);

    const expiredReceipt = Schema.decodeUnknownSync(catalog.decideReviewClientRequest.output)(await expired.json());

    assert.equal(expiredReceipt.status, ExoWakeRequestStatus.Expired);
    assert.deepEqual(await listGrants(), before);

    const denialPath = catalog.getReviewClientRequest.path.replace(':request_id', toDeny.requestId);
    const denialReview = await request({ url: target(denialPath), bearer: credential });
    const denialBody = await denialReview.json();

    assert.equal(denialReview.status, HttpStatusCode.Ok);

    const denialDisplay = Schema.decodeUnknownSync(catalog.getReviewClientRequest.output)(denialBody);
    const denied = await decide('deny', denialDisplay);
    const denialReplay = await decide('approve', denialDisplay);

    assert.equal(denied.status, ExoWakeRequestStatus.Denied);
    assert.deepEqual(denialReplay, denied);

    const browserApproval = catalog.approveExoWakeRequest.path.replace(':request_id', toDeny.requestId);

    const deniedInBrowser = await owner.browser.request({
      url: target(browserApproval),
      method: HttpMethod.Post,
      headers,
      body: JSON.stringify({ grant_days: EXO_WAKE_LONG_GRANT_DAYS }),
    });

    assert.equal(deniedInBrowser.status, HttpStatusCode.Ok);

    const browserReceipt = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.approveExoWakeRequest.output))(
      deniedInBrowser.text,
    );

    assert.equal(browserReceipt.status, ExoWakeRequestStatus.Denied);
    assert.deepEqual(await listGrants(), before);

    const beforeApproval = DateTime.nowUnsafe();
    const approved = await decide('approve', reviewed);
    const afterApproval = DateTime.nowUnsafe();

    assert.equal(approved.status, ExoWakeRequestStatus.Approved);
    assert.equal(approved.grantDays, EXO_WAKE_LONG_GRANT_DAYS);

    const grants = await listGrants();
    const grant = grants.find((candidate) => candidate.grantId === requested.requestId);
    const lifetime = Duration.days(EXO_WAKE_LONG_GRANT_DAYS);
    const earliestExpiry = DateTime.addDuration(beforeApproval, lifetime);
    const latestExpiry = DateTime.addDuration(afterApproval, lifetime);

    assert.ok(grant !== undefined);
    assert.equal(grants.length, before.length + 1);
    assert.deepEqual(
      grants.filter((candidate) => candidate.grantId !== requested.requestId),
      before,
    );
    assert.equal(grant.grantDays, EXO_WAKE_LONG_GRANT_DAYS);
    assert.ok(DateTime.isGreaterThanOrEqualTo(grant.expiresAt, earliestExpiry));
    assert.ok(DateTime.isLessThanOrEqualTo(grant.expiresAt, latestExpiry));
    assert.deepEqual(await decide('approve', reviewed), approved);
    assert.deepEqual(await listGrants(), grants);

    const resumedWake = startCli({ stack, account: owner, args: wakeArgs });
    const collected = await resumedWake.finished;
    const targetText = await readFile(targetFile, 'utf8');
    const targetCredential = Schema.decodeUnknownSync(Profile)(targetText);
    const targetStatus = await stat(targetFile);

    assert.equal(collected.status, 0);
    assert.equal(targetStatus.mode % PUBLIC_FILE_PERMISSION_RANGE, 0);
    assert.ok(targetCredential.credential === wakeDraft.credential);
    assert.ok(!collected.stdout.includes(wakeDraft.credential) && !collected.stderr.includes(wakeDraft.credential));

    await assert.rejects(access(draftFile));
  } finally {
    const revoked = await owner.browser.request({ url: pairUrl, method: HttpMethod.Delete, headers, body: '{}' });

    assert.equal(revoked.status, HttpStatusCode.Ok);
  }

  await assertStatus(await request({ url: target(readPath), bearer: credential }), HttpStatusCode.Unauthorized);

  const listed = await owner.browser.request({ url: listUrl });

  assert.equal(listed.status, HttpStatusCode.Ok);

  const remainingPairs = Schema.decodeUnknownSync(Schema.fromJsonString(catalog.listReviewClientPairs.output))(
    listed.text,
  );

  assert.deepEqual(remainingPairs.items, []);

  const replacementArgs = [
    'session',
    'wake-review-pair',
    sessionId,
    '--workspace',
    workspaceId,
    '--review-file',
    reviewFile,
  ];

  const replacement = startCli({ stack, account: owner, args: replacementArgs });

  try {
    const notice = await replacement.waitForApproval();
    const replacementPairId = notice.url.searchParams.get('wakeReviewPair');
    const profileText = await readFile(reviewFile, 'utf8');
    const pending = Schema.decodeUnknownSync(Profile)(profileText);

    assert.ok(typeof replacementPairId === 'string');
    assert.notEqual(replacementPairId, pairUrl.pathname.split('/').at(-1));
    assert.ok(pending.credential !== credential);

    await assertStatus(
      await request({ url: target(readPath), bearer: pending.credential }),
      HttpStatusCode.Unauthorized,
    );
  } finally {
    await replacement.stop();
  }

  const grantPath = catalog.revokeExoWake.path.replace(':grant_id', requested.requestId);

  const revokedGrant = await owner.browser.request({
    url: target(grantPath),
    method: HttpMethod.Delete,
    headers,
    body: '{}',
  });

  assert.equal(revokedGrant.status, HttpStatusCode.Ok);
}
