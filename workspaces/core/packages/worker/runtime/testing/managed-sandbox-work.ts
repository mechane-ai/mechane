import { HttpMethod, HttpStatusCode, WorkspaceId } from '@mechane/records';
import {
  MANAGED_PROVIDER_SCOPE_HEADER,
  MANAGED_RELEASE_GENERATION_HEADER,
  MANAGED_WORK_PATH,
  ManagedReleaseOutcome,
  ManagedSandboxWorkAction,
  ManagedWorkerAllocation,
  ManagedWorkerSession,
} from '@mechane/sandbox-wire';
import { Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadRuntimeConfiguration } from '../src/config.ts';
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
  guestImageDigest: null,
  additionalTools: [],
  webAccess: 'packages',
  additionalHosts: [],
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

void test('installed requests send the original allocation identity through the strict wire boundary', async (context) => {
  const session = {
    workspaceId: '9c33e440-7e88-4cf0-9f67-1a476f381ed3',
    environmentId: 'env_fixture',
    sessionId: 'sesn_fixture',
  };

  const allocation = { ...session, generation: 1 };
  const providerScope = 'a'.repeat(HEX_LENGTH);
  const input = {
    ...allocation,
    sandbox,
    providerScope,
    launchRequested: true,
    configuration: { internal: 'fixture' },
    store: { internal: 'fixture' },
  };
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

    const headers = new Headers(init.headers);

    if (init.method === HttpMethod.Post) {
      assert.equal(headers.get(MANAGED_PROVIDER_SCOPE_HEADER), providerScope);
    }

    return new Response(null, {
      status: HttpStatusCode.NoContent,
      headers: { [MANAGED_PROVIDER_SCOPE_HEADER]: providerScope, [MANAGED_RELEASE_GENERATION_HEADER]: '1' },
    });
  });

  assert.equal(await touchManagedSandboxWorker(input), false);
  assert.equal(await releaseManagedSandboxWorker(input), ManagedReleaseOutcome.Completed);
  assert.equal(await destroySessionWorkspace(input), true);

  assert.deepEqual(received, [
    { ...allocation, action: ManagedSandboxWorkAction.Touch },
    { ...allocation, action: ManagedSandboxWorkAction.Release },
    session,
  ]);

  const successor = { ...input, generation: allocation.generation + 1 };

  assert.equal(await releaseManagedSandboxWorker(successor), ManagedReleaseOutcome.Conflict);
});

const HEX_LENGTH = 64;
const GUEST_DIGEST = `sha256:${'a'.repeat(HEX_LENGTH)}`;

void test(
  'loadRuntimeConfiguration extracts guestImageDigest from MECHANE_CONTAINER_IMAGE and parses sandbox defaults',
  { timeout: 5000 },
  () => {
    const baseEnvironment = {
      MECHANE_DATABASE_URL: 'postgres://user:pass@127.0.0.1:5432/mechane',
      MECHANE_CREDENTIAL_KEYRING: JSON.stringify({ current: 'v1', keys: { v1: 'f'.repeat(HEX_LENGTH) } }),
      MECHANE_MODEL_UPSTREAM_URL: 'https://models.example.invalid',
      MECHANE_MODEL_UPSTREAM_KEY: 'fixture-key',
      MECHANE_MODEL_OFFERS: JSON.stringify([
        {
          id: 'openai/gpt-6.1-sol',
          inputMicrosPerMillionTokens: 1,
          outputMicrosPerMillionTokens: 1,
          cacheReadMicrosPerMillionTokens: 1,
          cacheWriteMicrosPerMillionTokens: 1,
          contextWindowTokens: 128_000,
          maxOutputTokens: 16_384,
        },
      ]),
      MECHANE_ORIGIN: 'https://mechane.example.invalid',
      MECHANE_SANDBOX_PROVIDER: 'cloudflare',
      MECHANE_SANDBOX_ORIGIN: 'https://sandbox.example.invalid',
      MECHANE_SANDBOX_SERVICE_KEY: 'sandbox-key',
    };

    const withImage = loadRuntimeConfiguration({
      environment: {
        ...baseEnvironment,
        MECHANE_CONTAINER_IMAGE: `registry.cloudflare.com/acct/mechane-guest@${GUEST_DIGEST}`,
        MECHANE_SANDBOX_HOSTS: JSON.stringify(['docs.example.org']),
      },
    });

    assert.equal(withImage.sandbox.guestImageDigest, GUEST_DIGEST);
    assert.deepEqual(withImage.sandbox.additionalHosts, ['docs.example.org']);
    assert.equal(withImage.sandbox.webAccess, 'packages');

    const withoutImage = loadRuntimeConfiguration({ environment: baseEnvironment });

    assert.equal(withoutImage.sandbox.guestImageDigest, null);
  },
);
