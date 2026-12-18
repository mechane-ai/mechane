import { openPool, poolContext } from '@mechane/authority-store';
import { RequestConflict, TODOIST_PROGRAM_NAME } from '@mechane/protocol';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectActive } from '../src/store/managed/program-revisions.ts';

const TEST_TIMEOUT_MS = 5000;

void test(
  'an agent cannot activate a tested draft after the owner replaces the head',
  { timeout: TEST_TIMEOUT_MS },
  async (context) => {
    const pool = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
    const store = poolContext(pool);
    context.after(async () => await pool.end());

    const target = {
      workspaceId: 'workspace',
      principalId: 'owner',
      agentId: 'agent_writer',
      name: TODOIST_PROGRAM_NAME,
    };
    const revision = 'a'.repeat(40);
    const time = '2026-12-18T00:00:00.000Z';
    const candidate = { revision, parent_revision: null, digest: 'b'.repeat(64), created_at: time, tested: true };
    const current = {
      agent_id: target.agentId,
      name: target.name,
      updated_at: time,
      head_revision: 'c'.repeat(40),
      active_revision: 'd'.repeat(40),
    };

    context.mock.method(pool, 'query', async (_statement: string, parameters: ReadonlyArray<unknown>) => {
      if (parameters.includes(revision)) return { rows: [candidate] };

      return { rows: [current] };
    });

    const author = { sessionId: 'session', expectedHeadRevision: revision };

    await assert.rejects(selectActive({ context: store, target: { ...target, author }, revision }), RequestConflict);
  },
);
