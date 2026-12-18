import { failManagedRequest } from '@mechane/model-gateway';
import { HttpHeader, HttpMethod, HttpStatusCode, RecordId } from '@mechane/records';
import {
  INSTALLED_TOOL_CHECKPOINT,
  INSTALLED_TOOL_RECOVERY,
  INSTALLED_TOOL_DELIVERY,
  installedComputerPath,
  installedComputerServicePath,
  InstalledToolDelivery,
  MANAGED_PROVIDER_SCOPE_HEADER,
  SandboxCheckpointResult,
} from '@mechane/sandbox-wire';
import { Redacted, Schema } from 'effect';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { submitInstalledToolCheckpoint } from '../src/managed/installed-tool-checkpoint.ts';
import { replayInstalledToolResults, sendInstalledToolResults } from '../src/managed/installed-tool-receipts.ts';

type Checkpoint = Parameters<typeof submitInstalledToolCheckpoint>[0];
type Stop = Parameters<Checkpoint['worker']['stop']>[0];
type Observation = { readonly response: Response; readonly stops: ReadonlyArray<Stop> };

const grant = {
  hasSkill: false,
  workspaceId: '11111111-1111-4111-8111-111111111111',
  environmentId: 'env_test',
  sessionId: 'sesn_test',
  agentId: 'agent_test',
  workId: 'work_test',
  generation: 1,
} as const;

const rejected = { status: HttpStatusCode.PreconditionFailed } as const;
const failed = SandboxCheckpointResult.cases.Failed.make({ reason: 'private workspace failure' });
const generation = RecordId.make('412a2e55-bb78-489d-b9e9-208e0abbab44');
const committed = SandboxCheckpointResult.cases.Committed.make({ generation });

async function sendCheckpoint(reply: Response, current: Checkpoint['grant']): Promise<Observation> {
  const path = installedComputerPath({ ...grant, resource: INSTALLED_TOOL_CHECKPOINT });
  const request = new Request(new URL(path, 'https://mechane.example.test'), {
    method: HttpMethod.Post,
    headers: { [HttpHeader.Authorization]: 'Bearer fixture' },
    body: JSON.stringify({ toolId: 'tool_test' }),
  });

  const stops: Array<Stop> = [];
  const response = await submitInstalledToolCheckpoint({
    request,
    grant,
    submit: async () => reply,
    worker: {
      allocations: {
        authorizeComputer: async ({ token, sessionId, access }) =>
          token === 'fixture' && sessionId === grant.sessionId && access === 'checkpoint' ? current : null,
      },
      digestWorkToken: (token) => `digest-${token}`,
      stop: async (command) => {
        stops.push(command);

        return null;
      },
    },
  });

  return { response, stops };
}

void test(
  'a terminal checkpoint rejection requests graceful recovery of the submitting lease',
  { timeout: 5000 },
  async () => {
    const { response, stops } = await sendCheckpoint(Response.json(failed, rejected), grant);
    const { workspaceId, environmentId, workId } = grant;

    assert.deepEqual(stops, [{ workspaceId, environmentId, workId, tokenHash: 'digest-fixture', shouldForce: false }]);
    assert.equal(response.status, HttpStatusCode.PreconditionFailed);
    assert.equal(await response.text(), '');
  },
);

void test('a delayed checkpoint rejection cannot stop a replacement allocation', { timeout: 5000 }, async () => {
  const { stops } = await sendCheckpoint(Response.json(failed, rejected), {
    ...grant,
    generation: grant.generation + 1,
  });

  assert.deepEqual(stops, []);
});

void test('an unrelated precondition error leaves the worker running', { timeout: 5000 }, async () => {
  const { stops } = await sendCheckpoint(new Response('unrelated refusal', rejected), grant);

  assert.deepEqual(stops, []);
});

void test('only a verified generation permits tool result publication', { timeout: 5000 }, async () => {
  const invalid = [
    new Response('private gateway reply'),
    Response.json(failed),
    Response.json({ ...committed, generation: 'invalid' }),
    Response.json(committed, { status: HttpStatusCode.PartialContent }),
  ];

  for (const reply of invalid) {
    await assert.rejects(sendCheckpoint(reply, grant), { status: HttpStatusCode.BadGateway });
  }

  const { response, stops } = await sendCheckpoint(Response.json({ ...committed, private: 'internal' }), grant);

  assert.equal(response.status, HttpStatusCode.Ok);
  assert.deepEqual(await response.json(), committed);
  assert.deepEqual(stops, []);
});

void test('inactive allocations return 409 regardless of RPC wording', { timeout: 15000 }, async (context) => {
  const bundle = await build({
    stdin: {
      resolveDir: import.meta.dirname,
      contents: `
        import { DurableObject } from 'cloudflare:workers';
        import { serveSandbox } from '@mechane/sandbox';
        export class Sandbox extends DurableObject {
          async recoverAllocationToolResult() {
            throw Object.assign(new Error('Lease superseded'), { _tag: 'ManagedAllocationInactive' });
          }
        }
        export default { fetch: (request, environment) => serveSandbox({ request, environment }) };`,
    },
    bundle: true,
    format: 'esm',
    external: ['cloudflare:*', 'node:*'],
    write: false,
  });
  const [worker] = bundle.outputFiles;
  assert.ok(worker !== undefined);

  const key = 'sandbox-service-key-for-testing-only';
  const options = convertV4MiniflareOptions({
    cf: {},
    compatibilityDate: '2026-10-28',
    compatibilityFlags: ['nodejs_compat'],
    modules: [{ type: 'ESModule', path: 'worker.mjs', contents: worker.text }],
    durableObjects: { SANDBOXES: 'Sandbox' },
    bindings: { MECHANE_SANDBOX_SERVICE_KEY: key },
  });
  const runtime = new Miniflare(options);
  context.after(async () => await runtime.dispose());

  const path = installedComputerServicePath({ ...grant, resource: INSTALLED_TOOL_RECOVERY });
  const response = await runtime.dispatchFetch(new URL(path, 'https://sandbox.example.test').href, {
    method: HttpMethod.Post,
    headers: { [HttpHeader.Authorization]: `Bearer ${key}` },
    body: JSON.stringify({ workId: grant.workId, generation: grant.generation }),
  });

  assert.equal(response.status, HttpStatusCode.Conflict);
  assert.deepEqual(await response.json(), { error: 'ManagedAllocationInactive' });
});

void test(
  'lost work keeps the saved result until the original lease receives exact acceptance',
  { timeout: 5000 },
  async (context) => {
    const sandbox = { origin: 'https://sandbox.example.test', bearer: Redacted.make('fixture') };
    const scope = { ...grant, leaseId: 'lease_original', configuration: { sandbox }, providerScope: 'a'.repeat(64) };
    const toolId = 'sevt_test';
    const event = { type: 'user.tool_result', tool_use_id: toolId, content: [{ type: 'text', text: 'saved' }] };
    const accepted = { ...event, id: 'sevt_result', processed_at: '2026-01-01T00:00:00Z' };
    const saved = { pending: true };

    context.mock.method(globalThis, 'fetch', async (address: URL, request: RequestInit) => {
      assert.equal(new Headers(request.headers).get(MANAGED_PROVIDER_SCOPE_HEADER), scope.providerScope);

      if (address.pathname.endsWith(INSTALLED_TOOL_RECOVERY)) {
        assert.equal(request.body, JSON.stringify({ workId: grant.workId, generation: grant.generation }));

        return Response.json(saved.pending ? { generation, toolId, event } : null);
      }

      assert.ok(address.pathname.endsWith(INSTALLED_TOOL_DELIVERY));
      saved.pending = false;

      return new Response(null, { status: HttpStatusCode.NoContent });
    });

    for (const status of [HttpStatusCode.BadRequest, HttpStatusCode.Forbidden]) {
      async function send(): Promise<never> {
        return failManagedRequest(status, 'Refused');
      }

      await assert.rejects(replayInstalledToolResults({ ...scope, send }), { status });
      assert.ok(saved.pending);
    }

    const uncertain = { ...accepted, is_error: true };

    await assert.rejects(replayInstalledToolResults({ ...scope, send: async () => [uncertain] }), {
      status: HttpStatusCode.BadGateway,
    });
    assert.ok(saved.pending);

    await replayInstalledToolResults({
      ...scope,
      send: async (batch) => {
        assert.deepEqual(batch, { sessionId: scope.sessionId, workerLeaseId: scope.leaseId, events: [event] });

        return [accepted];
      },
    });
    assert.equal(saved.pending, false);
  },
);

void test('a live result must agree with storage before admission and with Pi before deletion', async (context) => {
  const sandbox = { origin: 'https://sandbox.example.test', bearer: Redacted.make('fixture') };
  const event = { type: 'user.tool_result', tool_use_id: 'sevt_result', content: [{ type: 'text', text: 'saved' }] };
  const batch = { sessionId: grant.sessionId, workerLeaseId: 'lease_original', events: [event] };
  const scope = { ...grant, configuration: { sandbox }, batch, providerScope: 'b'.repeat(64) };
  const accepted = { ...event, id: 'sevt_accepted', processed_at: '2026-01-01T00:00:00Z' };
  const storage = { matches: false, delivered: false };

  context.mock.method(globalThis, 'fetch', async (address: URL, request: RequestInit) => {
    assert.ok(address.pathname.endsWith(INSTALLED_TOOL_DELIVERY));
    assert.equal(new Headers(request.headers).get(MANAGED_PROVIDER_SCOPE_HEADER), scope.providerScope);

    if (!storage.matches) {
      return new Response(null, { status: HttpStatusCode.Conflict });
    }

    const delivery = await Schema.decodeUnknownPromise(Schema.fromJsonString(InstalledToolDelivery))(request.body);

    assert.equal(delivery.generation, scope.generation);
    storage.delivered = delivery.isAccepted;

    return new Response(null, { status: HttpStatusCode.NoContent });
  });

  const send = context.mock.fn(async () => [accepted]);

  await assert.rejects(sendInstalledToolResults({ ...scope, send }), { status: HttpStatusCode.Unavailable });
  assert.equal(send.mock.callCount(), 0);
  storage.matches = true;
  const wrong = { ...accepted, content: [{ type: 'text', text: 'other' }] };

  await assert.rejects(sendInstalledToolResults({ ...scope, send: async () => [wrong] }), {
    status: HttpStatusCode.BadGateway,
  });
  assert.equal(storage.delivered, false);
  assert.deepEqual(await sendInstalledToolResults({ ...scope, send }), [accepted]);
  assert.equal(storage.delivered, true);
});
