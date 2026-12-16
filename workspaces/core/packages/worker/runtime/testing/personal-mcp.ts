import type { McpToolAnnotations } from '@ai-sdk/mcp';
import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { managedWakeDeadline } from '../src/managed/engine-wake.ts';
import { listManagedEvents } from '../src/managed/event-log/read.ts';
import { executeManagedMcpCall } from '../src/managed/mcp/dispatch.ts';
import { readPersonalMcp } from '../src/managed/mcp/personal-read.ts';
import { readManagedMcpSettings } from '../src/managed/mcp/settings.ts';
import type { ManagedMcpTarget } from '../src/managed/mcp/types.ts';
import type { NativeDispatch } from '../src/managed/native-dispatch.ts';
import { ActiveNativeSessions, choose, enqueue, Sessions } from '../src/managed/scheduler.ts';

const TOKEN = 'synthetic-personal-mcp-secret';
const REPLACEMENT = 'synthetic-replacement';
const TOOL = 'read_fixture';
const Rpc = Schema.Struct({ method: Schema.String, id: Schema.optional(Schema.Number) });

type Service = {
  readonly annotations: McpToolAnnotations;
  readonly tokenAfterDiscovery: string | null;
  readonly result: unknown;
};

const defaults: Readonly<Service> = {
  annotations: { readOnlyHint: true },
  tokenAfterDiscovery: TOKEN,
  result: { content: [{ type: 'text', text: 'fixture' }], structuredContent: { secret: TOKEN } },
};

function fixture(context: TestContext) {
  const service = { ...defaults, hasCalled: false };
  let token: string | null = TOKEN;

  context.mock.method(globalThis, 'fetch', async (address: RequestInfo | URL, init: RequestInit) => {
    const request = new Request(address, init);

    if (request.method !== HttpMethod.Post) {
      return new Response(null, { status: HttpStatusCode.MethodNotAllowed });
    }

    const message = Schema.decodeUnknownSync(Rpc)(await request.json());
    service.hasCalled ||= message.method === 'tools/call';
    assert.equal(request.headers.get(HttpHeader.Authorization), `Bearer ${token}`);

    function reply(value: unknown) {
      return Response.json({ jsonrpc: '2.0', id: message.id, result: value });
    }

    switch (message.method) {
      case 'initialize':
        return reply({
          protocolVersion: '2025-03-26',
          capabilities: { tools: {} },
          serverInfo: { name: 'fixture', version: '1' },
        });
      case 'notifications/initialized':
        return new Response(null, { status: HttpStatusCode.Accepted });
      case 'tools/list':
        token = service.tokenAfterDiscovery;
        return reply({ tools: [{ name: TOOL, inputSchema: { type: 'object' }, annotations: service.annotations }] });
      case 'tools/call':
        return reply(service.result);
      default:
        throw new Error('Unsupported fixture request');
    }
  });

  const read = {
    serverUrl: 'http://127.0.0.1/mcp',
    allowedTools: [TOOL],
    toolName: TOOL,
    input: {},
    signal: new AbortController().signal,
    async authorize() {
      if (token === null) {
        throw new Error(TOKEN);
      }

      return Redacted.make(token);
    },
  };

  return { read, service };
}

function safeFailure(error: unknown): boolean {
  return (
    error instanceof Error &&
    error.cause === undefined &&
    ![TOKEN, REPLACEMENT].some((token) => error.message.includes(token))
  );
}

const sessionId = 'sesn_native_dispatch';

async function openSession() {
  const harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models: createModels() },
    BACKGROUND_CONTEXT,
  );

  await harness.commit(async (transaction) => {
    const state = await transaction.doc(Sessions, sessionId, null);
    state.id = sessionId;
    state.publicSessionId = sessionId;
    state.activeEvent = 'sevt_original';
    state.status = 'running';
    state.tools = JSON.stringify([
      {
        type: 'mcp_toolset',
        mcp_server_name: 'fixture',
        default_config: { enabled: true, permission_policy: { type: 'always_allow' } },
      },
    ]);

    await ActiveNativeSessions.put(transaction, sessionId, sessionId);
    await enqueue(transaction, sessionId);
    await choose(transaction);
  }, BACKGROUND_CONTEXT);

  return harness;
}

function pendingMcp(harness: Harness, read: ReturnType<typeof fixture>['read']) {
  const control = { isHeld: false, holdAtDispatch: true };
  const server = { name: 'fixture', url: read.serverUrl };
  const dispatch: NativeDispatch = {
    harness,
    context: BACKGROUND_CONTEXT,
    call: {
      sessionId,
      nativeId: 'task_1',
      name: TOOL,
      mcpServerName: server.name,
      kind: 'mcp',
      input: {},
      policy: 'always_allow',
    },
    evaluate: async () => ({ evaluated_permission: 'allow', evaluation: { type: 'always_allow' } }),
    wake() {},
    exclusive: async (_signal, run) => await run(read.signal),
    isDispatchHeld: async () => control.isHeld,
    async withDispatchAdmission(commit) {
      if (control.isHeld) {
        return null;
      }

      return await commit();
    },
  };

  const runtime = {
    settings: readManagedMcpSettings({ MECHANE_MCP_ALLOWED_HOSTNAMES: '["127.0.0.1"]' }),
    workspaceId: 'ws_1',
    agentId: 'agent_1',
    threadId: 'sthr_1',
    sessionId,
    servers: [server],
    authorize: async (target: ManagedMcpTarget) => {
      if (target.threadId !== undefined && control.holdAtDispatch) {
        control.isHeld = true;
      }

      return { server, actor: null, token: await read.authorize() };
    },
  };

  return { control, request: { ...dispatch, runtime, currentEpoch: async () => 1 } };
}

void test(
  'a hold after MCP discovery preserves the approved call across recovery',
  { timeout: 5000 },
  async (testing) => {
    const { service, read } = fixture(testing);
    const harness = await openSession();
    const stop = new AbortController();
    const { control, request } = pendingMcp(harness, read);

    try {
      const pending = executeManagedMcpCall({
        ...request,
        context: withAbortSignal(stop.signal, BACKGROUND_CONTEXT),
        wake() {
          if (control.isHeld) {
            stop.abort();
          }
        },
      });

      await assert.rejects(pending, { name: 'AbortError' });
      assert.equal(service.hasCalled, false);

      const before = await listManagedEvents(harness, { sessionId });

      assert.deepEqual(
        before.data.map((event) => event.type),
        ['agent.mcp_tool_use'],
      );

      const next = await managedWakeDeadline(harness, []);

      assert.ok(next !== null && next > Date.now());
      testing.mock.method(Date, 'now', () => next);
      await managedWakeDeadline(harness, []);
      assert.equal(await harness.commit(choose, BACKGROUND_CONTEXT), sessionId);
      control.holdAtDispatch = false;
      control.isHeld = false;
      const result = await executeManagedMcpCall(request);

      assert.equal(result.isError, false);
      assert.equal(service.hasCalled, true);
      service.hasCalled = false;
      control.isHeld = true;
      assert.deepEqual(await executeManagedMcpCall(request), result);
      assert.equal(service.hasCalled, false);

      const after = await listManagedEvents(harness, { sessionId });

      assert.deepEqual(
        after.data.map((event) => event.type),
        ['agent.mcp_tool_use', 'agent.mcp_tool_result'],
      );
      assert.equal(after.data[1]?.['mcp_tool_use_id'], before.data[0]?.id);
    } finally {
      stop.abort();
      await harness.close(BACKGROUND_CONTEXT);
    }
  },
);

void test(
  'personal reads require current consent and a read-only tool at dispatch',
  { timeout: 5000 },
  async (context) => {
    const { service, read } = fixture(context);

    await assert.rejects(readPersonalMcp({ ...read, allowedTools: [] }), safeFailure);
    service.annotations = {};
    await assert.rejects(readPersonalMcp(read), safeFailure);
    service.annotations = { readOnlyHint: true, destructiveHint: true };
    await assert.rejects(readPersonalMcp(read), safeFailure);
    service.annotations = { readOnlyHint: true };
    service.tokenAfterDiscovery = null;
    await assert.rejects(readPersonalMcp(read), safeFailure);
    assert.equal(service.hasCalled, false);
  },
);

void test('personal reads return only bounded text from successful calls', { timeout: 5000 }, async (context) => {
  const { service, read } = fixture(context);

  service.tokenAfterDiscovery = REPLACEMENT;
  assert.equal(await readPersonalMcp(read), 'fixture');
  service.result = { content: [{ type: 'text', text: 'λ'.repeat(10_000) }] };
  assert.doesNotMatch(await readPersonalMcp(read), /λ/u);
  service.result = { isError: true, content: [{ type: 'text', text: 'fixture' }] };
  await assert.rejects(readPersonalMcp(read), safeFailure);
});

void test(
  'personal reads reject credentials echoed across blocks or after refresh',
  { timeout: 5000 },
  async (context) => {
    const { service, read } = fixture(context);

    service.tokenAfterDiscovery = REPLACEMENT;
    service.result = { content: [{ type: 'text', text: TOKEN }] };
    await assert.rejects(readPersonalMcp(read), safeFailure);
    service.result = {
      content: [
        { type: 'text', text: 'synthetic-' },
        { type: 'text', text: 'replacement' },
      ],
    };
    await assert.rejects(readPersonalMcp(read), safeFailure);
    service.result = { isError: true, content: [{ type: 'text', text: REPLACEMENT }] };
    await assert.rejects(readPersonalMcp(read), safeFailure);
  },
);
