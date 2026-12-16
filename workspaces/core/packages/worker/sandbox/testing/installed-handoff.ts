import { HttpMethod, HttpStatusCode, MachineId } from '@mechane/records';
import { DateTime, Duration, Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { GuestConnection, MachineProvider } from '../src/types.ts';
import { observeInstalledWorkspace, startInstalledWorkspace } from '../src/workspace/installed-session-workspace.ts';
import { sqliteStore } from './store/sqlite-store.ts';

const claim = {
  sessionId: 'sesn_fixture',
  environmentId: 'env_fixture',
  workId: 'work_fixture',
  workSecret: 'fixture',
  apiOrigin: 'https://example.invalid',
} as const;

function unexpected(): never {
  return assert.fail('A ready guest needs no provisioning or storage access');
}

function readyGuest() {
  const deliveries: Array<unknown> = [];
  const guest: GuestConnection = {
    fetch: async ({ init }) => {
      if (init.method === HttpMethod.Head) {
        return new Response(null, { status: HttpStatusCode.NotFound });
      }

      deliveries.push(init.body);

      return new Response(null, { status: HttpStatusCode.Accepted });
    },
    startup: unexpected,
    execute: unexpected,
    health: async () => true,
  };
  const provider: MachineProvider = {
    startupTimeout: () => Duration.zero,
    start: unexpected,
    stop: unexpected,
    connect: async () => Option.some(guest),
    isAbsent: async () => false,
    confirmsIdentity: async () => true,
    restoredWorkspace: unexpected,
    snapshotReport: unexpected,
  };
  const bucket: R2Bucket = {
    head: unexpected,
    get: unexpected,
    put: unexpected,
    delete: unexpected,
    list: unexpected,
    createMultipartUpload: unexpected,
    resumeMultipartUpload: unexpected,
  };

  return { deliveries, provider, workspace: { bucket, owner: 'handoff' } };
}

void test(
  'a hold during startup keeps the work credential off the guest through handoff retries',
  { timeout: 5000 },
  async (context) => {
    const { store, close } = sqliteStore();
    context.after(close);
    const now = DateTime.nowUnsafe();
    const machineId = MachineId.make('d59354ae-4ab0-43b1-a2ba-e1ef281f4709');
    store.openMachine({ machineId, now });
    store.readyMachine({ machineId, now });

    const { deliveries, provider, workspace } = readyGuest();
    let isHeld = false;

    async function canHandoff() {
      return !isHeld;
    }

    async function beforeHandoff() {
      isHeld = true;
    }

    const input = { provider, workspace, store, claim, canHandoff, isToolDurabilityEnforced: false };
    const retry = { ...input, canRetryHandoff: true };

    assert.equal(await startInstalledWorkspace({ ...input, beforeHandoff }), HttpStatusCode.Unavailable);
    assert.equal(await observeInstalledWorkspace(retry), HttpStatusCode.Unavailable);
    assert.deepEqual(deliveries, []);

    isHeld = false;
    assert.equal(await observeInstalledWorkspace(retry), HttpStatusCode.Accepted);
    assert.deepEqual(deliveries, [JSON.stringify(claim)]);
  },
);
