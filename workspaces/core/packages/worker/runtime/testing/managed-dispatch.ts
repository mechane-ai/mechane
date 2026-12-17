import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage, ProviderDoc } from '@earendil-works/pi-durable';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { managedWakeDeadline } from '../src/managed/engine-wake.ts';
import { createExecutionGate } from '../src/managed/execution-gate.ts';
import { dispatchModel } from '../src/managed/model-dispatch.ts';
import { ActiveNativeSessions, choose, enqueue, Sessions, Slot } from '../src/managed/scheduler.ts';
import { WEB_TOOLS_DISABLED } from '../src/managed/tools/web-settings.ts';

const threadId = 'sthr_child';
const sessionId = 'sesn_parent';

void test(
  'a delayed grant cannot start work and a failed release cannot replace its result',
  { timeout: 5000 },
  async (context) => {
    const grant = { epoch: 1 };
    const seen: Array<number> = [];
    const gate = createExecutionGate({
      acquire: async () => ({ epoch: grant.epoch, signal: context.signal }),
      epoch: async () => 2,
      async release() {
        throw new Error('Release reply was lost');
      },
    });

    async function deliver(_signal: AbortSignal, epoch: number): Promise<string> {
      seen.push(epoch);

      return 'committed';
    }

    await assert.rejects(gate.run(context.signal, deliver));
    assert.deepEqual(seen, []);
    grant.epoch = 2;
    assert.equal(await gate.run(context.signal, deliver), 'committed');
    assert.deepEqual(seen, [2]);
  },
);

void test(
  'a held model retry releases the agent and resumes the original delegated turn',
  { timeout: 5000 },
  async (testing) => {
    const harness = await Harness.open(
      new MemoryStorage(),
      { registry: createRegistry(), models: createModels() },
      BACKGROUND_CONTEXT,
    );
    const stop = new AbortController();

    try {
      const providerSessionId = await harness.commit(async (transaction) => {
        const native = await transaction.createConversation({ ownership: { kind: 'ownerless' } });
        const state = await transaction.doc(Sessions, threadId, null);

        Object.assign(state, {
          id: threadId,
          threadId,
          publicSessionId: sessionId,
          conversation: native.id,
          status: 'running',
          activeEvent: 'sevt_input',
          activation: 'original',
        });
        await ActiveNativeSessions.put(transaction, threadId, threadId);
        await enqueue(transaction, threadId);
        await choose(transaction);

        const provider = await transaction.doc(ProviderDoc, native.id);

        return provider.sessionId;
      }, BACKGROUND_CONTEXT);

      const dispatched: Array<string> = [];
      const releases: Array<string> = [];
      let phase: 'preflight' | 'admission' | 'open' = 'preflight';
      let now = Date.now();
      testing.mock.method(Date, 'now', () => now);

      const identity = createExecutionGate({
        acquire: async () => ({ epoch: 1, signal: stop.signal }),
        epoch: async () => 1,
        async release() {
          releases.push(phase);

          if (phase === 'open') {
            return;
          }

          const slot = await harness.snapshot(Slot, BACKGROUND_CONTEXT);
          assert.deepEqual(dispatched, []);
          assert.equal(slot?.owner, null);

          const deadline = await managedWakeDeadline(harness, []);
          assert.ok(deadline !== null && deadline > now);

          phase = phase === 'preflight' ? 'admission' : 'open';
          now = deadline;
          await managedWakeDeadline(harness, []);
          assert.equal(await harness.commit(choose, BACKGROUND_CONTEXT), threadId);
        },
      });

      await dispatchModel({
        harness,
        localId: threadId,
        web: WEB_TOOLS_DISABLED,
        identity,
        signal: stop.signal,
        providerSessionId,
        isDispatchHeld: async () => phase === 'preflight',
        wake() {},
        async run(current): Promise<void | null> {
          assert.notEqual(phase, 'preflight');
          const owner = await current();

          if (phase === 'admission') {
            return null;
          }

          dispatched.push(owner.sessionId, owner.threadId, owner.activationId);
        },
      });

      assert.deepEqual(releases, ['preflight', 'admission', 'open']);
      assert.deepEqual(dispatched, [sessionId, threadId, 'original']);
    } finally {
      stop.abort();
      await harness.close(BACKGROUND_CONTEXT);
    }
  },
);
