import { openPool } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, ProgramNotFound, RequestConflict } from '@mechane/protocol';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { createProgramStore } from '../src/store/managed/programs.ts';

const target = { workspaceId: 'workspace', principalId: 'owner', agentId: 'agent_writer', name: 'forecast' } as const;
const revision = 'a'.repeat(40);

const time = '2026-12-18T00:00:00.000Z';
const candidate = { revision, parent_revision: null, digest: 'b'.repeat(64), created_at: time, tested: true } as const;
const current = {
  agent_id: target.agentId,
  name: target.name,
  updated_at: time,
  head_revision: 'c'.repeat(40),
  active_revision: revision,
} as const;

type Rows = (parameters: ReadonlyArray<unknown>) => ReadonlyArray<unknown>;

function programs(context: TestContext, rows: Rows): ReturnType<typeof createProgramStore> {
  const pool = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });

  context.after(async () => await pool.end());
  context.mock.method(pool, 'query', async (_statement: string, parameters: ReadonlyArray<unknown>) => ({
    rows: rows(parameters),
  }));

  const store: StoreContext = { client: pool, atomic: (operation) => operation(store) };

  return createProgramStore({ context: store, keyring: { current: 'v1', keys: { v1: 'a'.repeat(64) } } });
}

void test('an author needs current activation rights and the tested head', { timeout: 5000 }, async (context) => {
  const author = { sessionId: 'sesn_writer', expectedHeadRevision: revision };
  const permission = { name: target.name, principalId: target.principalId, canActivate: false };

  const records = programs(context, (parameters) => {
    if (parameters.includes(author.sessionId)) return [permission];

    if (parameters.includes(revision)) return [candidate];

    if (parameters.includes(target.name)) return [current];

    return [{ role: 'owner' }];
  });

  const activation = { ...target, author, revision };

  await assert.rejects(records.activate(activation), ProgramNotFound);

  permission.canActivate = true;

  await assert.rejects(records.activate(activation), RequestConflict);
});

void test('a missing execution grant blocks both the run and its late result', { timeout: 5000 }, async (context) => {
  const request = {
    workspaceId: target.workspaceId,
    name: target.name,
    sessionId: 'sesn_wake',
    tokenHash: 'current-token-hash',
    runId: '11111111-1111-4111-8111-111111111111',
    inputDigest: 'c'.repeat(64),
  };

  const records = programs(context, () => []);

  await assert.rejects(records.pin(request), KeyUnrecognized);
  await assert.rejects(
    records.finish({ ...request, ...target, mode: 'live', revision, output: null, error: null }),
    KeyUnrecognized,
  );
});

void test('a shared workspace owner cannot enable exo program execution', { timeout: 5000 }, async (context) => {
  const records = programs(context, (parameters) => {
    if (parameters.includes(revision)) return [candidate];

    if (parameters.includes(target.name)) return [current];

    return [{ role: 'owner', personal_owner_id: null }];
  });

  const grant = { ...target, grantId: '22222222-2222-4222-8222-222222222222', isEnabled: true };

  await assert.rejects(records.configureExecution(grant), RequestConflict);
});
