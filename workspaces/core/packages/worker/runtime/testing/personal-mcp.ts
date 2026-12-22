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
import { currentExecution } from '../src/managed/model-dispatch.ts';
import type { NativeDispatch } from '../src/managed/native-dispatch.ts';
import { ActiveNativeSessions, choose, enqueue, Sessions } from '../src/managed/scheduler.ts';
import { WEB_TOOLS_DISABLED } from '../src/managed/tools/web-settings.ts';

const TOKEN = 'synthetic-personal-mcp-secret';
const REPLACEMENT = 'synthetic-replacement';
const FINISH_TOOL = 'runs_finish';
const runFinished: Readonly<Record<string, boolean>> = { 'exo.systems/run-finished': true };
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

function fixture(context: TestContext, tool = 'read_fixture') {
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
        return reply({ tools: [{ name: tool, inputSchema: { type: 'object' }, annotations: service.annotations }] });
      case 'tools/call':
        return reply(service.result);
      default:
        throw new Error('Unsupported fixture request');
    }
  });

  const read = {
    serverUrl: 'http://127.0.0.1/mcp',
    allowedTools: [tool],
    toolName: tool,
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

  const root = await harness.root(BACKGROUND_CONTEXT);

  await harness.commit(async (transaction) => {
    const state = await transaction.doc(Sessions, sessionId, null);
    state.conversation = root.id;
    state.activation = 'activation';
    state.id = sessionId;
    state.publicSessionId = sessionId;
    state.activeEvent = 'sevt_original';
    state.status = 'running';
    state.tools = JSON.stringify([
      {
        type: 'mcp_toolset',
        mcp_server_name: 'exo',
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
  const control = { isHeld: false, holdAtDispatch: true, isSealedExoRun: false };
  const server = { name: 'exo', url: read.serverUrl };

  const dispatch: NativeDispatch = {
    harness,
    context: BACKGROUND_CONTEXT,
    call: {
      sessionId,
      nativeId: 'task_1',
      name: read.toolName,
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

      return { server, actor: null, token: await read.authorize(), isSealedExoRun: control.isSealedExoRun };
    },
  };

  return { control, request: { ...dispatch, runtime } };
}

void test(
  'a hold after MCP discovery preserves the approved call across recovery',
  { timeout: 5000 },
  async (testing) => {
    const { service, read } = fixture(testing, FINISH_TOOL);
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
      service.result = { content: [], _meta: runFinished };
      const result = await executeManagedMcpCall(request);

      assert.equal(result.isError, false);
      assert.equal(result.control?.terminate, undefined);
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
  'only a successful sealed finish closes model dispatch, including replay',
  { timeout: 5000 },
  async (context) => {
    const { service, read } = fixture(context, FINISH_TOOL);
    const harness = await openSession();

    context.after(() => harness.close(BACKGROUND_CONTEXT));

    const { control, request } = pendingMcp(harness, read);
    control.holdAtDispatch = false;
    control.isSealedExoRun = true;

    service.result = { isError: true, content: [], _meta: runFinished };

    const failed = await executeManagedMcpCall(request);

    assert.equal(failed.isError, true);
    assert.equal(failed.control?.terminate, undefined);
    await currentExecution(harness, WEB_TOOLS_DISABLED);

    service.result = defaults.result;
    const call = { ...request.call, nativeId: 'task_2' };
    const result = await executeManagedMcpCall({ ...request, call });
    control.isSealedExoRun = false;
    const replay = await executeManagedMcpCall({ ...request, call });

    assert.equal(result.control?.terminate, true);
    assert.deepEqual(replay, result);

    const continuation = currentExecution(harness, WEB_TOOLS_DISABLED);

    await assert.rejects(continuation);
  },
);

void test(
  'a sealed issue update ends the turn only when exo confirms completion',
  { timeout: 5000 },
  async (context) => {
    const { service, read } = fixture(context, 'issues_update');
    const harness = await openSession();

    context.after(() => harness.close(BACKGROUND_CONTEXT));

    const { control, request } = pendingMcp(harness, read);
    control.holdAtDispatch = false;
    control.isSealedExoRun = true;
    service.result = { content: [], structuredContent: { _meta: runFinished } };

    const ordinary = await executeManagedMcpCall(request);

    assert.equal(ordinary.isError, false);
    assert.equal(ordinary.control?.terminate, undefined);
    await currentExecution(harness, WEB_TOOLS_DISABLED);

    service.result = { content: [], _meta: runFinished };
    const call = { ...request.call, nativeId: 'task_2' };
    const finished = await executeManagedMcpCall({ ...request, call });

    assert.equal(finished.control?.terminate, true);
    const continuation = currentExecution(harness, WEB_TOOLS_DISABLED);

    await assert.rejects(continuation);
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
