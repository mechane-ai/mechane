import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createSession } from '@earendil-works/pi-durable';
import { applySqliteMigrations, SQLITE_MIGRATIONS } from '@earendil-works/pi-durable/storage/sqlite';
import { openNodeSqliteDatabase } from '@earendil-works/pi-durable/storage/sqlite/node';
import { HttpStatusCode } from '@mechane/records';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sessions } from '../src/managed/scheduler.ts';
import { openPassiveSessionStorage } from '../src/managed/store/passive-session-storage.ts';

void test('cold inspection cannot initialize or upgrade Pi storage', { timeout: 5000 }, async () => {
  const unavailable = { status: HttpStatusCode.Unavailable };
  const empty = await openNodeSqliteDatabase(':memory:');

  await assert.rejects(openPassiveSessionStorage(empty), unavailable);

  const previous = await openNodeSqliteDatabase(':memory:');

  await applySqliteMigrations(previous, SQLITE_MIGRATIONS.slice(0, -1));
  await assert.rejects(openPassiveSessionStorage(previous), unavailable);

  const current = await openNodeSqliteDatabase(':memory:');

  await applySqliteMigrations(current);

  const reader = createSession(await openPassiveSessionStorage(current));

  try {
    assert.equal(await reader.snapshot(Sessions, 'sesn_unknown', BACKGROUND_CONTEXT), undefined);
  } finally {
    await reader.close(BACKGROUND_CONTEXT);
  }
});
