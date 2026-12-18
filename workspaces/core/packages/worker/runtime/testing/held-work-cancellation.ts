import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createSession } from '@earendil-works/pi-durable';
import type { Harness } from '@earendil-works/pi-durable';
import { openNodeSqliteDatabase, openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { ManagedStoreError } from '@mechane/control-store';
import type { ControlStore } from '@mechane/control-store';
import { HeldWorkReview } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptInputs, preflightManagedEvents } from '../src/managed/admission.ts';
import { inspectManagedCalls } from '../src/managed/call-diagnostics.ts';
import { managedWakeDeadline } from '../src/managed/engine-wake.ts';
import { listManagedEvents } from '../src/managed/event-log/read.ts';
import { inspectHeldWork } from '../src/managed/held-work-cancellation.ts';
import { createManagedSessionLifecycle } from '../src/managed/session-lifecycle.ts';
import { serveHeldCancellation } from '../src/managed/session-mutation.ts';
import type { MutationOptions } from '../src/managed/session-mutation.ts';
import { openPassiveSessionStorage } from '../src/managed/store/passive-session-storage.ts';
import { managedThread } from '../src/managed/threads.ts';
import { reconcileWorkerDemand } from '../src/managed/worker-demand.ts';
import { admitWorkerExposure } from '../src/managed/worker-exposure.ts';
import { heldWorker, leaseId, sessionId, threadId, workspaceId } from './held-worker.ts';

const meta = {
  id: sessionId,
  publicId: sessionId,
  scope: { workspaceId, agentId: 'agent' },
  state: 'live',
  origin: null,
  receipt: null,
  revision: 1,
  at: null,
} as const;
const document = { id: sessionId, status: 'terminated' } as const;

async function unexpected(): Promise<never> {
  throw new Error('Unexpected control operation');
}

type ControlInput = Pick<ControlStore['managed']['sessions'], 'applyMutation'>;

function control({ applyMutation }: ControlInput): Omit<MutationOptions, 'harness' | 'workspaceId'> {
  return {
    withControl: async (operation) =>
      await operation({
        managed: {
          sessions: { applyMutation },
          worker: { environments: { isInstalled: unexpected }, allocations: { status: unexpected } },
        },
      }),
    forwardMetadata: [],
    validateBudgetModels: () => assert.fail(),
  };
}

function lifecycle({ harness, applyMutation }: ControlInput & { readonly harness: Harness }) {
  return createManagedSessionLifecycle({
    harness,
    workspaceId,
    ...control({ applyMutation }),
    eraseChildren: unexpected,
    destroyInstalledWorkspace: unexpected,
    sealErasure: unexpected,
    resumeBudget: unexpected,
  });
}

async function inspectCold({ path }: { readonly path: string }) {
  const reader = createSession(await openPassiveSessionStorage(await openNodeSqliteDatabase(path)));

  try {
    const response = await inspectManagedCalls({
      reader,
      method: 'inspectHeldWork',
      input: { sessionId, leaseId },
      delegate: () => assert.fail(),
      meta,
    });

    return Schema.decodeUnknownSync(HeldWorkReview, { onExcessProperty: 'error' })(await response.json());
  } finally {
    await reader.close(context);
  }
}

async function assertNoDemand({ harness }: { readonly harness: Harness }) {
  harness.resume();
  await harness.waitForIdle(context);
  const demand = await reconcileWorkerDemand({
    harness,
    workspaceId,
    withControl: unexpected,
    wakeInstalledSession: () => assert.fail(),
  });
  assert.equal(demand, null);
  assert.equal(await managedWakeDeadline(harness, [demand]), null);
}

void test(
  'recovering a cancelled wait keeps history without replaying the worker or model',
  { timeout: 5000 },
  async (testing) => {
    const { harness: warm, open, mutation, submission, provider, path, review } = await heldWorker({ testing });
    await warm.close(context);
    assert.deepEqual(await inspectCold({ path }), review);
    const harness = await open();
    const before = await listManagedEvents(harness, { sessionId });
    const rejected = lifecycle({
      harness,
      applyMutation: async () => {
        throw new ManagedStoreError(HttpStatusCode.Conflict, 'Stale revision');
      },
    });
    await assert.rejects(rejected.mutateSession({ ...mutation, mutationId: 'refused' }), {
      status: HttpStatusCode.Conflict,
    });
    const rotated = { ...mutation, changes: { ...mutation.changes, credentialId: crypto.randomUUID() } };
    const lost = lifecycle({
      harness,
      applyMutation: async ({ changes }) => {
        assert.equal(changes?.['credentialId'], mutation.changes.credentialId);
        throw new Error('Lost acknowledgment');
      },
    });
    await assert.rejects(lost.mutateSession(mutation), /Lost acknowledgment/u);
    await assert.rejects(lost.mutateSession(rotated), /Lost acknowledgment/u);
    await harness.close(context);

    const cold = await open();
    const recovered = lifecycle({ harness: cold, applyMutation: async () => ({ applied: false, document }) });
    await recovered.recoverManagedMutations();
    const restored = await cold.submission(submission, context);
    assert.ok(restored !== undefined);
    const result = await restored.wait(context);
    assert.equal(result.reason, 'aborted');
    assert.deepEqual(await recovered.mutateSession(mutation), document);
    assert.deepEqual(await recovered.mutateSession(rotated), document);
    await assert.rejects(recovered.mutateSession({ ...rotated, principalId: 'other' }), {
      status: HttpStatusCode.Conflict,
    });
    await assert.rejects(
      recovered.mutateSession({ ...rotated, changes: { ...rotated.changes, workId: 'work_other' } }),
      { status: HttpStatusCode.Conflict },
    );
    const thread = await managedThread(cold, { sessionId, threadId });
    assert.equal(thread.status, 'terminated');
    assert.equal(thread['archived_at'], null);
    const after = await listManagedEvents(cold, { sessionId });
    assert.deepEqual(after.data.slice(0, -1), before.data);
    assert.equal(after.data.at(-1)?.type, 'session.status_terminated');
    const message = preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text: 'later' }] }]);
    await assert.rejects(
      cold.commit((transaction) => acceptInputs({ transaction, scope: { sessionId }, inputs: message }), context),
      { status: HttpStatusCode.BadRequest },
    );
    await assertNoDemand({ harness: cold });
    assert.equal(provider.state.callCount, 1);
  },
);

void test('exposure without a new event invalidates a reviewed cancellation', { timeout: 5000 }, async (testing) => {
  const { harness, mutation } = await heldWorker({ testing });
  const history = await listManagedEvents(harness, { sessionId });
  await admitWorkerExposure(harness, { sessionId, leaseId }, history.data);
  const owner = lifecycle({ harness, applyMutation: unexpected });
  await assert.rejects(inspectHeldWork({ reader: harness, sessionId, leaseId }), { status: HttpStatusCode.Conflict });
  await assert.rejects(owner.mutateSession(mutation), { status: HttpStatusCode.Conflict });
  assert.deepEqual(await listManagedEvents(harness, { sessionId }), history);
});

void test(
  'only exactly reviewed queued messages survive cancellation unprocessed',
  { timeout: 5000 },
  async (testing) => {
    const { harness, mutation, open, provider } = await heldWorker({ testing });
    const owner = lifecycle({ harness, applyMutation: unexpected });
    const message = preflightManagedEvents([
      { type: 'user.message', content: [{ type: 'text', text: 'next' }] },
      { type: 'user.message', content: [{ type: 'text', text: 'another' }] },
    ]);
    const accepted = await harness.commit(
      (transaction) => acceptInputs({ transaction, scope: { sessionId }, inputs: message }),
      context,
    );
    const review = await inspectHeldWork({ reader: harness, sessionId, leaseId });
    assert.deepEqual(
      review.pendingEventIds,
      accepted.map(({ id }) => id),
    );
    const changes = { ...mutation.changes, ...review };
    for (const stale of [
      mutation.changes,
      { ...changes, sequence: mutation.changes.sequence },
      { ...changes, toolUseId: 'different' },
      { ...changes, pendingEventIds: review.pendingEventIds.toReversed() },
    ]) {
      await assert.rejects(owner.mutateSession({ ...mutation, changes: stale }), { status: HttpStatusCode.Conflict });
    }
    const approved = lifecycle({ harness, applyMutation: async () => ({ applied: true, document }) });
    assert.deepEqual(await approved.mutateSession({ ...mutation, changes }), document);
    await harness.close(context);
    const cold = await open();
    const history = await listManagedEvents(cold, { sessionId });
    assert.deepEqual(
      history.data.filter((event) => event.processed_at === null),
      accepted,
    );
    await assertNoDemand({ harness: cold });
    assert.equal(provider.state.callCount, 1);
  },
);

void test(
  'refused cancellation never opens an engine or advances the previous alarm',
  { timeout: 5000 },
  async (testing) => {
    const { harness, mutation, path, review } = await heldWorker({ testing });
    await harness.close(context);
    const session = createSession(await openNodeSqliteStorage(path));
    testing.after(() => session.close(context));
    const alarms: Array<string> = [];
    const host: Parameters<typeof serveHeldCancellation>[0]['host'] = {
      ...control({
        applyMutation: async () => {
          assert.deepEqual(alarms, ['armed']);
          throw new ManagedStoreError(HttpStatusCode.Conflict, 'Stale revision');
        },
      }),
      withReader: async (_row, read) => await read({ harness: session }),
      openEngine: unexpected,
      schedulePump: () => assert.fail(),
      arm: async () => {
        alarms.push('armed');
        return async () => {
          alarms.push('restored');
        };
      },
    };
    const stale = { ...mutation, changes: { ...mutation.changes, sequence: review.sequence - 1 } };
    await assert.rejects(serveHeldCancellation({ host, row: meta, input: stale }), { status: HttpStatusCode.Conflict });
    assert.deepEqual(alarms, []);
    await assert.rejects(serveHeldCancellation({ host, row: meta, input: mutation }), {
      status: HttpStatusCode.Conflict,
    });
    assert.deepEqual(alarms, ['armed', 'restored']);
    assert.deepEqual(await inspectHeldWork({ reader: session, sessionId, leaseId }), review);
  },
);

void test(
  'a cold host retires the reviewed submission before scheduling projection',
  { timeout: 5000 },
  async (testing) => {
    const { harness, mutation, open, path, submission } = await heldWorker({ testing });
    await harness.close(context);
    const stages: Array<string> = [];
    const host: Parameters<typeof serveHeldCancellation>[0]['host'] = {
      ...control({
        applyMutation: async () => {
          stages.push('applied');
          return { applied: true, document };
        },
      }),
      withReader: async (_row, read) => {
        const session = createSession(await openNodeSqliteStorage(path));
        try {
          return await read({ harness: session });
        } finally {
          await session.close(context);
        }
      },
      openEngine: async () => {
        stages.push('opened');
        return { harness: await open() };
      },
      schedulePump: () => stages.push('scheduled'),
      arm: async () => {
        stages.push('armed');
        return unexpected;
      },
    };
    const response = await serveHeldCancellation({ host, row: meta, input: mutation });
    assert.deepEqual(await response.json(), document);
    assert.deepEqual(stages, ['armed', 'applied', 'opened', 'scheduled']);
    const cold = await open();
    const restored = await cold.submission(submission, context);
    assert.ok(restored !== undefined);
    const result = await restored.wait(context);
    assert.equal(result.reason, 'aborted');
    await assertNoDemand({ harness: cold });
  },
);
