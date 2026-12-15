import type { McpToolAnnotations } from '@ai-sdk/mcp';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { readPersonalMcp } from '../src/managed/mcp/personal-read.ts';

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
