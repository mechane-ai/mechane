import { ManagedStoreError, openPool, poolContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinManagedAgent } from '../src/store/managed/agent-pins.ts';
import { deploymentRunErrors } from '../src/store/managed/deployment-errors.ts';

const TEST_TIMEOUT_MS = 5000;
const scope = { workspaceId: 'workspace', principalId: 'owner', isAdmin: false } as const;
const archived = { id: 'retired', version: 1, archived_at: '2026-01-01T00:00:00.000Z' } as const;
const coordinator = {
  id: 'coordinator',
  version: 1,
  archived_at: null,
  definition: {
    name: 'Coordinator',
    model: 'model',
    multiagent: { type: 'coordinator', agents: [{ id: archived.id, version: archived.version }] },
  },
} as const;

void test(
  'archived primary and child pins pause schedules regardless of diagnostic wording',
  { timeout: TEST_TIMEOUT_MS },
  async (testContext) => {
    const pool = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
    const context = poolContext(pool);
    const agents = [coordinator, archived];

    testContext.after(async () => await pool.end());
    testContext.mock.method(pool, 'query', async (_sql: string, values: ReadonlyArray<unknown>) => ({
      rows: agents.filter((agent) => values.includes(agent.id)),
    }));

    const results = await Promise.allSettled(agents.map(({ id }) => pinManagedAgent({ context, scope, id })));

    for (const result of results) {
      assert.equal(result.status, 'rejected');

      const failure: unknown = result.reason;

      assert.ok(failure instanceof ManagedStoreError);
      assert.equal(failure.status, HttpStatusCode.BadRequest);
      assert.equal(failure.wireError, undefined);

      failure.message = '  Cannot start a session after agent archival  ';

      const error = deploymentRunErrors.classify(failure);

      assert.deepEqual(error, { type: 'agent_archived_error', message: 'Cannot start a session after agent archival' });
      assert.ok(deploymentRunErrors.isAutoPausing(error.type));
    }
  },
);
