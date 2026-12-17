import { observeEvent } from '@mechane/utilities';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAgentSlotClient } from '../src/client.ts';
import { SlotSupersededError } from '../src/store/slot-fence.ts';
import { sqliteSlot } from './store/sqlite-slot.ts';

void test(
  'delayed acquisition and cancellation cannot displace a replacement engine',
  { timeout: 5000 },
  async (context) => {
    const { slot, close } = sqliteSlot();
    context.after(close);
    const first = { holderId: 'thread', sessionId: 'session', doName: 'object', generation: 1, attempt: 1 };

    await assert.rejects(slot.acquire(first), SlotSupersededError);
    await slot.recoverInstance(first);
    const { value: prior } = await slot.acquire(first);
    assert.ok(prior.status === 'granted');

    const replacement = { ...first, generation: 2 };
    await slot.recoverInstance(replacement);
    const { value: current } = await slot.acquire(replacement);
    assert.ok(current.status === 'granted');
    assert.ok(current.epoch > prior.epoch);

    await slot.recoverInstance(replacement);
    await slot.cancel(first);
    await assert.rejects(slot.acquire(first), SlotSupersededError);
    const { value: replay } = await slot.acquire(replacement);
    assert.ok(replay.status === 'granted');
    assert.equal(replay.epoch, current.epoch);
  },
);

void test('a lost registration reply recovers the same engine generation', { timeout: 5000 }, async (context) => {
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const fetch = context.mock.fn<DurableObjectStub['fetch']>(async () => Response.json(null));

  fetch.mock.mockImplementationOnce(async (_url, init) => {
    const stop = init?.signal;
    assert.ok(stop);
    await observeEvent({ source: new EventTarget(), type: 'reply', stop }).observed;
    return Response.json(null);
  });

  const client = createAgentSlotClient({
    scope: { workspaceId: 'workspace', agentId: 'agent' },
    namespace: { getByName: () => ({ fetch }) },
  });
  const recovery = client.recoverInstance('thread', 1);

  context.mock.timers.runAll();
  await recovery;

  const [original, replay] = fetch.mock.calls;
  assert.ok(original !== undefined && replay !== undefined);
  assert.equal(replay.arguments[1]?.body, original.arguments[1]?.body);
});
