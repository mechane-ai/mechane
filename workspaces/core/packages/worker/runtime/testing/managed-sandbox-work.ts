import { HttpMethod, HttpStatusCode, WorkspaceId } from '@mechane/records';
import {
  MANAGED_WORK_PATH,
  ManagedSandboxWorkAction,
  ManagedWorkerAllocation,
  ManagedWorkerSession,
} from '@mechane/sandbox-wire';
import { Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SandboxRuntimeConfiguration } from '../src/config.ts';
import {
  destroySessionWorkspace,
  releaseManagedSandboxWorker,
  touchManagedSandboxWorker,
} from '../src/tools/managed-sandbox-work.ts';

const sandbox = {
  provider: 'cloudflare',
  origin: 'https://sandbox.example.invalid',
  bearer: Redacted.make('fixture'),
  image: '',
  workerIdleMs: null,
  tensorlake: { apiKey: null, baseUrl: '' },
  modal: { baseUrl: null, bearerToken: null, appName: '' },
} as const satisfies SandboxRuntimeConfiguration;

const SessionBody = Schema.fromJsonString(Schema.Struct({ workspaceId: WorkspaceId, ...ManagedWorkerSession.fields }));

const AllocationBody = Schema.fromJsonString(
  Schema.Struct({
    workspaceId: WorkspaceId,
    ...ManagedWorkerAllocation.fields,
    action: Schema.Literals([ManagedSandboxWorkAction.Touch, ManagedSandboxWorkAction.Release]),
  }),
);

await test('installed requests send the original allocation identity through the strict wire boundary', async (context) => {
  const session = {
    workspaceId: '9c33e440-7e88-4cf0-9f67-1a476f381ed3',
    environmentId: 'env_fixture',
    sessionId: 'sesn_fixture',
  };

  const allocation = { ...session, generation: 1 };
  const input = { ...allocation, sandbox, configuration: { internal: 'fixture' }, store: { internal: 'fixture' } };
  const url = new URL(MANAGED_WORK_PATH, sandbox.origin);
  const received: Array<typeof SessionBody.Type | typeof AllocationBody.Type> = [];
  const rejectExtraFields = { onExcessProperty: 'error' } as const;

  context.mock.method(globalThis, 'fetch', async (address: RequestInfo | URL, init: RequestInit) => {
    assert.deepEqual(address, url);

    function receive(): typeof SessionBody.Type | typeof AllocationBody.Type {
      if (init.method === HttpMethod.Delete) {
        return Schema.decodeUnknownSync(SessionBody, rejectExtraFields)(init.body);
      }

      assert.equal(init.method, HttpMethod.Post);

      return Schema.decodeUnknownSync(AllocationBody, rejectExtraFields)(init.body);
    }

    const command = receive();

    received.push(command);

    return new Response(null, { status: HttpStatusCode.NoContent });
  });

  assert.equal(await touchManagedSandboxWorker(input), false);
  await releaseManagedSandboxWorker(input);
  assert.equal(await destroySessionWorkspace(input), true);

  assert.deepEqual(received, [
    { ...allocation, action: ManagedSandboxWorkAction.Touch },
    { ...allocation, action: ManagedSandboxWorkAction.Release },
    session,
  ]);
});
