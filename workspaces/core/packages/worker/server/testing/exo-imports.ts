import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSkillRun } from '../src/exo-imports/check.ts';
import { publicReview, reviewImports } from '../src/exo-imports/review.ts';

const client = {
  workspaceId: '11111111-1111-4111-8111-111111111111',
  ownerGithubId: '42',
  ticket: `personal_${'t'.repeat(43)}`,
  keys: { authorization: Redacted.make('fixture'), wake: Redacted.make('fixture') },
} as const;

const source = {
  sourceKind: 'protected-stream',
  historyMonths: null,
  workspaceId: null,
  sessionId: null,
  grantId: null,
  programDigest: null,
  previousTokenHash: null,
} as const;
const dates = { fromDate: '2026-01-01', timeZone: 'America/Los_Angeles' } as const;

void test(
  'approval survives a completed import but rejects a different Garmin activity owner',
  { timeout: 5000 },
  async (context) => {
    const steps = {
      ...source,
      isInstalled: false,
      label: 'Steps',
      sourceId: '22222222-2222-4222-8222-222222222222',
      agentId: '33333333-3333-4333-8333-333333333333',
      garmin: { ...dates, schema: 'garmin.steps.v1' },
    };
    const activities = {
      ...source,
      isInstalled: false,
      label: 'Activities',
      sourceId: '44444444-4444-4444-8444-444444444444',
      agentId: '55555555-5555-4555-8555-555555555555',
      garmin: { ...dates, schema: 'garmin.activities.v1', ownerId: '123' },
    };

    context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method !== HttpMethod.Post) {
        return new Response('fixture program');
      }

      return Response.json({
        batchId: '66666666-6666-4666-8666-666666666666',
        exoWorkspaceId: 'personal',
        expiresAt: '2099-01-01T00:00:00Z',
        items: [steps, activities],
      });
    });

    async function approvalDigest(): Promise<string> {
      const review = await reviewImports({ client, principalId: 'owner', sessionId: 'browser' });

      return publicReview(review).digest;
    }

    const approval = await approvalDigest();

    steps.isInstalled = true;
    assert.equal(await approvalDigest(), approval);
    activities.garmin.ownerId = '456';
    assert.notEqual(await approvalDigest(), approval);
  },
);

void test('a hosted skill never starts a model on a mismatched or uncertain check', async (context) => {
  const runId = '44444444-4444-4444-8444-444444444444';
  const sourceId = '55555555-5555-4555-8555-555555555555';
  const sessionId = '66666666-6666-4666-8666-666666666666';
  const variables = {
    EXO_AGENT_SESSION: sessionId,
    EXO_SOURCE_ID: sourceId,
    EXO_WORKSPACE: 'personal',
    EXO_AGENT_ID: '33333333-3333-4333-8333-333333333333',
    EXO_SOURCE_KIND: 'todoist',
    EXO_IMPORTER_SHA256: 'reviewed',
  } as const;
  const skill = { sourceKind: 'todoist' as const, secret: Redacted.make('synthetic-credential'), variables };
  const proof = { sourceId, runId, state: 'complete' };
  const replies = [
    Response.json({ ...proof, sourceId: runId, state: 'review' }),
    Response.json({ ...proof, runId: sourceId, state: 'review' }),
    new Response('not JSON'),
    new Response(null, { status: HttpStatusCode.Unavailable }),
    Response.json(proof),
    Response.json({ ...proof, state: 'review' }),
  ];
  context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
    assert.equal(init?.body, JSON.stringify({ sessionId }));
    return replies.shift();
  });
  for (const outcome of ['pending', 'pending', 'pending', 'pending', 'complete', 'review']) {
    assert.equal(await checkSkillRun({ skill, runId }), outcome);
  }
});
