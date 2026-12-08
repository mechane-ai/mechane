import Anthropic from '@anthropic-ai/sdk';
import { call } from '@mechane/client';
import type { CallRequest } from '@mechane/client';
import { SharingGrantDays } from '@mechane/protocol';
import type { OperationName } from '@mechane/protocol';
import {
  HttpHeader,
  HttpMethod,
  HttpStatusCode,
  ManagedAgentId,
  ManagedSessionId,
  MediaType,
  PrincipalId,
  RoutineId,
} from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import { assertDayLongApproval } from '@mechane/testing';
import type { Account, ScenarioInput } from '@mechane/testing';
import { DateTime, Duration, Effect, Option, Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { verifyExoWake } from './verify-exo-wake.ts';

const RANDOM_BYTES = 32;
const CALL_TIMEOUT = Duration.seconds(15);
const MANUAL_INTERVAL_MINUTES = 1440;
const CALLBACK = 'https://exo.example.test/v1/oauth/mechane/callback';

type SharingFixture = Pick<ScenarioInput, 'stack'> & {
  readonly owner: Account;
  readonly member: Account;
  readonly workspaceId: WorkspaceId;
  readonly environmentId: string;
};

export async function verifySharingConsent({
  stack,
  owner,
  member,
  workspaceId,
  environmentId,
}: SharingFixture): Promise<void> {
  const secret = randomBytes(RANDOM_BYTES).toString('base64url');
  const clientCredential = Redacted.make(secret);
  const ownerCredential = Redacted.make(owner.token);
  const memberCredential = Redacted.make(member.token);
  const marker = randomUUID();
  const verifier = randomBytes(RANDOM_BYTES).toString('base64url');
  const destination = { clientId: 'exo', redirectUri: CALLBACK, exoWorkspaceId: randomUUID() } as const;

  const start = {
    ...destination,
    state: randomUUID(),
    codeChallenge: createHash('sha256').update(verifier).digest('base64url'),
    codeChallengeMethod: 'S256',
  } as const;

  async function request<Name extends OperationName>(input: CallRequest<Name>) {
    return await Effect.runPromise(
      call({
        ...input,
        origin: stack.origin,
        timeout: CALL_TIMEOUT,
        maxResponseBytes: Option.none(),
        userAgent: 'mechane-smoke',
      }),
    );
  }

  const managed = new Anthropic({
    baseURL: stack.origin.origin,
    apiKey: owner.token,
    maxRetries: 0,
    defaultHeaders: { 'anthropic-workspace-id': workspaceId },
  });

  const agent = await managed.beta.agents.create({ name: marker, model: 'claude-haiku-5-5' });
  const session = await managed.beta.sessions.create({ agent: agent.id, environment_id: environmentId });

  const deployment = await managed.beta.deployments.create({
    name: marker,
    agent: agent.id,
    environment_id: environmentId,
    initial_events: [{ type: 'user.message', content: [{ type: 'text', text: marker }] }],
  });

  const agentId = Schema.decodeUnknownSync(ManagedAgentId)(agent.id);
  const sessionId = Schema.decodeUnknownSync(ManagedSessionId)(session.id);
  const routineId = Schema.decodeUnknownSync(RoutineId)(randomUUID());

  await request({
    name: 'createRoutine',
    input: {
      workspaceId,
      sessionId,
      routineId,
      name: marker,
      instructions: marker,
      intervalMinutes: MANUAL_INTERVAL_MINUTES,
    },
    credential: ownerCredential,
  });

  await stack.restart({
    environment: { MECHANE_EXO_CLIENT_SECRET: secret, MECHANE_EXO_ORIGIN: new URL(CALLBACK).origin },
  });

  try {
    await assert.rejects(request({ name: 'startSharingRequest', input: start, credential: ownerCredential }), {
      status: HttpStatusCode.Unauthorized,
    });
    await assert.rejects(
      request({
        name: 'startSharingRequest',
        input: { ...start, redirectUri: stack.origin.href },
        credential: clientCredential,
      }),
      { status: HttpStatusCode.BadRequest },
    );

    const startedAt = DateTime.nowUnsafe();
    const started = await request({ name: 'startSharingRequest', input: start, credential: clientCredential });
    const consent = new URL(started.authorizationUrl);

    assert.equal(consent.origin, stack.origin.origin);

    const requestId = consent.searchParams.get('shareRequest');

    assert.ok(requestId !== null);

    const preview = await request({ name: 'previewSharingRequest', input: { requestId }, credential: ownerCredential });

    assert.equal(preview.exoWorkspaceId, destination.exoWorkspaceId);
    assert.equal(preview.redirectUri, CALLBACK);
    assert.deepEqual(started.expiresAt, preview.expiresAt);
    assertDayLongApproval({ startedAt, expiresAt: preview.expiresAt });

    const selection = {
      workspaceId,
      requestId,
      agentId,
      routineIds: [routineId],
      deploymentIds: [deployment.id],
      durationDays: SharingGrantDays.Maximum,
    };

    await assert.rejects(request({ name: 'approveSharingRequest', input: selection, credential: memberCredential }), {
      status: HttpStatusCode.Forbidden,
    });

    const memberPrincipalId = Schema.decodeUnknownSync(PrincipalId)(member.principalId);

    await request({
      name: 'setWorkspaceMember',
      input: { workspaceId, principalId: memberPrincipalId, role: 'owner' },
      credential: ownerCredential,
    });

    const otherOwner = new Anthropic({
      baseURL: stack.origin.origin,
      apiKey: member.token,
      maxRetries: 0,
      defaultHeaders: { 'anthropic-workspace-id': workspaceId },
    });

    try {
      await assert.rejects(otherOwner.beta.agents.retrieve(agentId), { status: HttpStatusCode.NotFound });
      await assert.rejects(request({ name: 'approveSharingRequest', input: selection, credential: memberCredential }), {
        status: HttpStatusCode.NotFound,
      });

      const foreign = await otherOwner.beta.agents.create({ name: marker, model: 'claude-haiku-5-5' });

      try {
        const adminVisible = await managed.beta.agents.retrieve(foreign.id);

        assert.equal(adminVisible.id, foreign.id);

        const second = await request({
          name: 'startSharingRequest',
          input: { ...start, state: randomUUID() },
          credential: clientCredential,
        });

        const secondRequest = new URL(second.authorizationUrl).searchParams.get('shareRequest');

        assert.ok(secondRequest !== null);

        const bare = {
          workspaceId,
          requestId: secondRequest,
          agentId: Schema.decodeUnknownSync(ManagedAgentId)(foreign.id),
          routineIds: [],
          deploymentIds: [],
        };

        const accepted = await request({ name: 'approveSharingRequest', input: bare, credential: ownerCredential });
        const secondCode = new URL(accepted.redirectUrl).searchParams.get('code');

        assert.ok(secondCode !== null);

        const isolated = await request({
          name: 'exchangeSharingCode',
          input: { ...destination, grantType: 'authorization_code', code: secondCode, codeVerifier: verifier },
          credential: clientCredential,
        });

        const defaultLifetime = Duration.days(SharingGrantDays.Default);

        assert.equal(isolated.expiresIn, Duration.toSeconds(defaultLifetime));

        const foreignCredential = Redacted.make(isolated.accessToken);

        const visible = await request({ name: 'readSharedAgent', input: {}, credential: foreignCredential });

        assert.equal(visible.agentId, foreign.id);
        assert.deepEqual(await request({ name: 'listSharedAutomations', input: {}, credential: foreignCredential }), {
          items: [],
        });

        const disconnected = await request({ name: 'disconnectSharedGrant', input: {}, credential: foreignCredential });

        assert.ok(disconnected.isRevoked);
        await assert.rejects(request({ name: 'readSharedAgent', input: {}, credential: foreignCredential }), {
          status: HttpStatusCode.Unauthorized,
        });
      } finally {
        await otherOwner.beta.agents.archive(foreign.id);
      }
    } finally {
      await request({
        name: 'setWorkspaceMember',
        input: { workspaceId, principalId: memberPrincipalId, role: 'member' },
        credential: ownerCredential,
      });
    }

    await assert.rejects(
      request({
        name: 'approveSharingRequest',
        input: { ...selection, deploymentIds: [randomUUID()] },
        credential: ownerCredential,
      }),
      { status: HttpStatusCode.NotFound },
    );

    const invalidDuration = await fetch(
      new URL(`/api/v1/workspaces/${workspaceId}/sharing/authorizations`, stack.origin),
      {
        method: HttpMethod.Post,
        headers: { [HttpHeader.Authorization]: `Bearer ${owner.token}`, [HttpHeader.ContentType]: MediaType.Json },
        body: JSON.stringify({
          request_id: requestId,
          agent_id: agentId,
          routine_ids: selection.routineIds,
          deployment_ids: selection.deploymentIds,
          duration_days: SharingGrantDays.Maximum + 1,
        }),
      },
    );

    await invalidDuration.body?.cancel();
    assert.equal(invalidDuration.status, HttpStatusCode.BadRequest);

    const approved = await request({ name: 'approveSharingRequest', input: selection, credential: ownerCredential });

    await assert.rejects(request({ name: 'approveSharingRequest', input: selection, credential: ownerCredential }), {
      status: HttpStatusCode.NotFound,
    });

    const callback = new URL(approved.redirectUrl);

    assert.equal(callback.searchParams.get('state'), start.state);
    assert.equal(callback.origin + callback.pathname, CALLBACK);

    const code = callback.searchParams.get('code');

    assert.ok(code !== null);

    const exchange = { ...destination, grantType: 'authorization_code', code, codeVerifier: verifier } as const;

    await assert.rejects(
      request({
        name: 'exchangeSharingCode',
        input: { ...exchange, exoWorkspaceId: randomUUID() },
        credential: clientCredential,
      }),
      { status: HttpStatusCode.Unauthorized },
    );
    await assert.rejects(
      request({
        name: 'exchangeSharingCode',
        input: { ...exchange, codeVerifier: randomBytes(RANDOM_BYTES).toString('base64url') },
        credential: clientCredential,
      }),
      { status: HttpStatusCode.Unauthorized },
    );

    const grant = await request({ name: 'exchangeSharingCode', input: exchange, credential: clientCredential });

    await assert.rejects(request({ name: 'exchangeSharingCode', input: exchange, credential: clientCredential }), {
      status: HttpStatusCode.Unauthorized,
    });

    const lifetime = Duration.days(SharingGrantDays.Maximum);

    assert.equal(grant.expiresIn, Duration.toSeconds(lifetime));

    const credential = Redacted.make(grant.accessToken);
    const shared = await request({ name: 'readSharedAgent', input: {}, credential });

    assert.equal(shared.agentId, agentId);
    assert.equal(shared.grantId, grant.grantId);
    await assert.rejects(request({ name: 'readSharedAgent', input: {}, credential: ownerCredential }), {
      status: HttpStatusCode.Unauthorized,
    });

    const automations = await request({ name: 'listSharedAutomations', input: {}, credential });

    assert.deepEqual(automations.items.map((item) => item.id).toSorted(), [routineId, deployment.id].toSorted());
    await verifyExoWake({ stack, owner, member, workspaceId, sessionId, managed, sharingToken: grant.accessToken });
    await assert.rejects(
      request({ name: 'listSharedRuns', input: { kind: 'routine', id: randomUUID() }, credential }),
      { status: HttpStatusCode.NotFound },
    );
    assert.deepEqual(
      await request({ name: 'listSharedRuns', input: { kind: 'deployment', id: deployment.id }, credential }),
      { items: [] },
    );
    await assert.rejects(request({ name: 'pauseRoutine', input: { workspaceId, routineId }, credential }), {
      status: HttpStatusCode.Unauthorized,
    });

    const listed = await request({ name: 'listSharingGrants', input: { workspaceId }, credential: ownerCredential });

    assert.ok(listed.items.some((item) => item.grantId === grant.grantId));
    await assert.rejects(
      request({
        name: 'revokeSharingGrant',
        input: { workspaceId, grantId: grant.grantId },
        credential: memberCredential,
      }),
      { status: HttpStatusCode.Forbidden },
    );

    const revoked = await request({
      name: 'revokeSharingGrant',
      input: { workspaceId, grantId: grant.grantId },
      credential: ownerCredential,
    });

    assert.ok(revoked.isRevoked);
    await assert.rejects(request({ name: 'readSharedAgent', input: {}, credential }), {
      status: HttpStatusCode.Unauthorized,
    });
  } finally {
    await stack.restart({ environment: { MECHANE_EXO_CLIENT_SECRET: null, MECHANE_EXO_ORIGIN: null } });
    await managed.beta.sessions.archive(session.id);
    await managed.beta.agents.archive(agent.id);
  }
}
