import { openPool, poolContext } from '@mechane/authority-store';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createInstalledEnvironmentStore } from '../src/store/managed/installed-environment.ts';

const TEST_TIMEOUT_MS = 5000;
const session = {
  workspaceId: 'workspace',
  environmentId: 'env_test',
  sessionId: 'sesn_test',
  maximumMachines: 1,
} as const;

void test(
  'a dispatch hold and a disabled computer policy have distinct queue states',
  { timeout: TEST_TIMEOUT_MS },
  async (context) => {
    const pool = openPool({ databaseUrl: 'postgres://127.0.0.1:5432/mechane' });
    const installed = createInstalledEnvironmentStore(poolContext(pool));
    let isHeld = true;

    context.after(async () => await pool.end());
    context.mock.method(pool, 'query', async (sql: string) => {
      if (sql.includes('mechane.installed_admission')) {
        return { rows: [{ isWaiting: true, isRecovering: false, isHeld }] };
      }

      return { rows: [{ policy: { isSuspended: false, hasSandboxes: true, machines: 0, dailyAllowanceMicros: 0 } }] };
    });

    assert.equal(await installed.queueStatus(session), 'dispatch_held');
    isHeld = false;
    assert.equal(await installed.queueStatus(session), 'disabled');
  },
);
