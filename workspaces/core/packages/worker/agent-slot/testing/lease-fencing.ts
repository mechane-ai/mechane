import assert from 'node:assert/strict';
import { test } from 'node:test';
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

    await slot.cancel(first);
    await assert.rejects(slot.acquire(first), SlotSupersededError);
    const { value: replay } = await slot.acquire(replacement);
    assert.ok(replay.status === 'granted');
    assert.equal(replay.epoch, current.epoch);
  },
);
