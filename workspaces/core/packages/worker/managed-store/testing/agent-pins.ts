import { ManagedStoreError, openPool, poolContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pinManagedAgent } from '../src/store/managed/agent-pins.ts';
import { deploymentRunErrors } from '../src/store/managed/deployment-errors.ts';
import { resolveFileMount } from '../src/store/managed/files.ts';
import { resolveMemoryMount } from '../src/store/managed/memory-stores.ts';
import { describeSkillMounts } from '../src/store/managed/skill-mounts.ts';
import { resolveAgentSkills } from '../src/store/managed/skills.ts';
import { validateSessionVaults } from '../src/store/managed/vault-resources.ts';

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

void test(
  'session resources preserve HTTP errors and pause schedules independently of diagnostic text',
  { timeout: TEST_TIMEOUT_MS },
  async (testContext) => {
    const pool = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
    const context = poolContext(pool);
    const vault = {
      ...archived,
      type: 'vault',
      display_name: 'Retired',
      metadata: {},
      created_at: archived.archived_at,
      updated_at: archived.archived_at,
    };
    const store = { ...archived, id: 'retired-store', type: 'memory_store' };
    const skills = [{ type: 'custom', skill_id: 'missing', version: 'v1' }];

    testContext.after(async () => await pool.end());
    testContext.mock.method(pool, 'query', async (_sql: string, values: ReadonlyArray<unknown>) => {
      const rows = [vault, store].filter(({ id }) => values.includes(id));

      return { rows, rowCount: rows.length };
    });

    const cases = [
      [validateSessionVaults(context, scope, [archived.id]), HttpStatusCode.BadRequest, 'vault_archived_error'],
      [validateSessionVaults(context, scope, ['missing']), HttpStatusCode.NotFound, 'vault_not_found_error'],
      [
        resolveFileMount({ context, scope, fileId: 'missing', mountPath: undefined }),
        HttpStatusCode.NotFound,
        'file_not_found_error',
      ],
      [
        resolveMemoryMount({ context, scope, storeId: store.id }),
        HttpStatusCode.BadRequest,
        'memory_store_archived_error',
      ],
      [
        resolveMemoryMount({ context, scope, storeId: 'missing' }),
        HttpStatusCode.NotFound,
        'session_resource_not_found_error',
      ],
      [resolveAgentSkills({ context, scope, skills }), HttpStatusCode.BadRequest, 'skill_not_found_error'],
      [
        describeSkillMounts({ context, workspaceId: scope.workspaceId, agent: { skills } }),
        HttpStatusCode.Conflict,
        'skill_not_found_error',
      ],
    ] as const;

    const results = await Promise.allSettled(cases.map(([operation]) => operation));

    for (const [index, result] of results.entries()) {
      assert.equal(result.status, 'rejected');

      const failure: unknown = result.reason;
      const expected = cases[index];

      assert.ok(expected);
      const [, status, type] = expected;

      assert.ok(failure instanceof ManagedStoreError);
      assert.equal(failure.status, status);
      assert.equal(failure.wireError, undefined);

      failure.message = 'This resource has been retired';

      const error = deploymentRunErrors.classify(failure);

      assert.deepEqual(error, { type, message: failure.message });
      assert.ok(deploymentRunErrors.isAutoPausing(error.type));
    }
  },
);
