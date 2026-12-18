import { KeyUnrecognized } from '@mechane/protocol';
import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkSkillRun } from '../src/exo-imports/check.ts';
import { decideChanges } from '../src/exo-imports/program.ts';
import { publicReview, reviewImports } from '../src/exo-imports/review.ts';
import { ProgramExecutionFailed } from '../src/programs/execution-failed.ts';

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
      const review = await reviewImports({
        client,
        principalId: 'owner',
        sessionId: 'browser',
        reviewUpdate: async () => assert.fail('New sources must not read existing grants'),
      });

      return publicReview(review).digest;
    }

    const approval = await approvalDigest();

    steps.isInstalled = true;
    assert.equal(await approvalDigest(), approval);
    activities.garmin.ownerId = '456';
    assert.notEqual(await approvalDigest(), approval);
  },
);

void test('updates pin the saved key and replace only a changed program', { timeout: 5000 }, async (context) => {
  const replaces = {
    workId: '77777777-7777-4777-8777-777777777777',
    workspaceId: client.workspaceId,
    sessionId: 'sesn_reviewed',
    tokenHash: '1'.repeat(64),
    garminSchema: 'garmin.sleep.v1',
  } as const;
  const item = {
    ...source,
    replaces,
    label: 'Sleep',
    isInstalled: false,
    sourceId: '22222222-2222-4222-8222-222222222222',
    agentId: '33333333-3333-4333-8333-333333333333',
    sessionId: replaces.sessionId,
    workspaceId: replaces.workspaceId,
    previousTokenHash: replaces.tokenHash,
    grantId: '44444444-4444-4444-8444-444444444444',
    programDigest: `sha256:${'2'.repeat(64)}`,
  };
  context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) =>
    init?.method === HttpMethod.Post
      ? Response.json({
          batchId: '66666666-6666-4666-8666-666666666666',
          exoWorkspaceId: 'personal',
          expiresAt: '2099-01-01T00:00:00Z',
          items: [item],
        })
      : new Response('current program'),
  );
  async function review(fingerprint: string): ReturnType<typeof reviewImports> {
    return await reviewImports({
      client,
      principalId: 'owner',
      sessionId: 'browser',
      reviewUpdate: async () => ({ settings: { ...dates, schema: replaces.garminSchema }, fingerprint }),
    });
  }
  const saved = '3'.repeat(64);
  const update = await review(saved);
  const summary = publicReview(update);
  assert.equal(summary.items[0].replaces_work_id, replaces.workId);
  assert.equal(update.items[0].sessionId, null);
  assert.ok(!JSON.stringify(summary).includes(saved));
  const changed = await review('4'.repeat(64));
  assert.notEqual(changed.digest, update.digest);
  item.programDigest = update.items[0].programDigest;
  const renewal = await review(saved);
  assert.equal(renewal.items[0].sessionId, replaces.sessionId);
  assert.notEqual(renewal.digest, update.digest);
});

const runId = '44444444-4444-4444-8444-444444444444';
const sourceId = '55555555-5555-4555-8555-555555555555';
const sessionId = '66666666-6666-4666-8666-666666666666';
const grantId = '77777777-7777-4777-8777-777777777777';
const occurrenceId = '88888888-8888-4888-8888-888888888888';
const variables = {
  EXO_AGENT_SESSION: sessionId,
  EXO_SOURCE_ID: sourceId,
  EXO_WORKSPACE: 'personal',
  EXO_AGENT_ID: '33333333-3333-4333-8333-333333333333',
  EXO_SOURCE_KIND: 'todoist',
  EXO_IMPORTER_SHA256: 'reviewed',
} as const;
const skill = {
  managedAgentId: 'agent_todoist',
  sourceKind: 'todoist',
  secret: Redacted.make('synthetic-credential'),
  variables,
} as const;
const run = { grantId, occurrenceId, runId, resolveSkill: async (): Promise<typeof skill> => skill } as const;
const proof = { sourceId, runId, state: 'complete' } as const;
const target = { sessionId, grantId, occurrenceId } as const;
const program = { sourceId, runId, state: 'program' } as const;
const changeId = '99999999-9999-4999-8999-999999999999';
const claimId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const changes = [{ changeId, changedInTodoist: ['title'], changedInExo: [], eligible: true }] as const;
const batch = { ...program, claimId, changes } as const;

void test(
  'a hosted skill never starts a model on a mismatched or uncertain check',
  { timeout: 5000 },
  async (context) => {
    const replies = [
      Response.json({ ...proof, sourceId: runId, state: 'review' }),
      Response.json({ ...proof, runId: sourceId, state: 'review' }),
      new Response('not JSON'),
      new Response(null, { status: HttpStatusCode.Unavailable }),
      Response.json(proof),
      Response.json({ ...proof, state: 'review' }),
    ];
    context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
      assert.equal(init?.body, JSON.stringify(target));
      return replies.shift();
    });
    for (const outcome of ['pending', 'pending', 'pending', 'pending', 'complete', 'review']) {
      assert.equal(await checkSkillRun({ ...run, invoke: async () => assert.fail() }), outcome);
    }
  },
);

void test(
  'only redacted changes reach a program and only its validated decisions reach exo',
  { timeout: 5000 },
  async (context) => {
    const decisions = [{ changeId, action: 'use-todoist' }];
    const replies = [program, batch, { ...proof, claimId: null, changes: [] }];
    const bodies: Array<unknown> = [];
    context.mock.method(globalThis, 'fetch', async (_url: RequestInfo | URL, init?: RequestInit) => {
      bodies.push(init?.body);
      return Response.json(replies.shift());
    });
    const result = await checkSkillRun({
      ...run,
      invoke: async ({ input, validateOutput }) => {
        assert.deepEqual(input, { changes });
        assert.ok(validateOutput({ decisions }));
        assert.ok(!validateOutput({ decisions: [...decisions, ...decisions] }));
        return { decisions };
      },
    });
    assert.equal(result, 'complete');
    assert.deepEqual(bodies, [
      JSON.stringify(target),
      JSON.stringify(target),
      JSON.stringify({ ...target, claimId, decisions }),
    ]);
  },
);

void test('a new subtask changes the program batch even when its parent keeps the same change ID', async () => {
  const batches = new Set<string>();
  for (const eligible of [true, true, false]) {
    await decideChanges({
      sourceId,
      agentId: skill.managedAgentId,
      changes: [{ ...changes[0], eligible }],
      invoke: async ({ batchId }) => {
        batches.add(batchId);
        return { decisions: [{ changeId, action: 'review' }] };
      },
    });
  }
  assert.equal(batches.size, 2);
});

void test('program failure needs explicit exo wake approval for the same run', { timeout: 5000 }, async (context) => {
  const review = { ...proof, state: 'review' };
  const replies = [
    Response.json(program),
    Response.json(batch),
    Response.json({ ...review, runId: sourceId }),
    Response.json(program),
    Response.json(batch),
    Response.json(review),
    Response.json(program),
    Response.json(batch),
    new Response(null, { status: HttpStatusCode.Forbidden }),
  ];
  context.mock.method(globalThis, 'fetch', async () => replies.shift());
  const failed = {
    ...run,
    invoke: async (): Promise<never> => {
      throw new ProgramExecutionFailed({});
    },
  };
  assert.equal(await checkSkillRun(failed), 'pending');
  assert.equal(await checkSkillRun(failed), 'review');
  await assert.rejects(checkSkillRun(failed), KeyUnrecognized);
});
