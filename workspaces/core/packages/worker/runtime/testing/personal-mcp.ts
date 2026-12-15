import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readPersonalMcp } from '../src/managed/mcp/personal-read.ts';

const TOKEN = 'synthetic-personal-mcp-secret';
const TOOL = 'read_fixture';
const Rpc = Schema.Struct({ method: Schema.String, id: Schema.optional(Schema.Number) });

void test(
  'personal reads keep credentials private and stop on revocation after discovery',
  { timeout: 5000 },
  async (context) => {
    let isRevoked = false;
    let revokeOnDiscovery = false;
    let hasCalled = false;
    let annotations: { readonly readOnlyHint?: boolean } = {};
    let result: unknown = { content: [{ type: 'text', text: 'fixture' }], structuredContent: { secret: TOKEN } };

    context.mock.method(globalThis, 'fetch', async (address: RequestInfo | URL, init: RequestInit) => {
      const request = new Request(address, init);

      if (request.method !== HttpMethod.Post) {
        return new Response(null, { status: HttpStatusCode.MethodNotAllowed });
      }

      assert.equal(request.headers.get(HttpHeader.Authorization), `Bearer ${TOKEN}`);
      const message = Schema.decodeUnknownSync(Rpc)(await request.json());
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
          isRevoked = revokeOnDiscovery;
          return reply({ tools: [{ name: TOOL, inputSchema: { type: 'object' }, annotations }] });
        case 'tools/call':
          hasCalled = true;
          return reply(result);
        default:
          throw new Error('Unsupported fixture request');
      }
    });

    const read = {
      allowedHosts: ['127.0.0.1'],
      serverUrl: 'http://127.0.0.1/mcp',
      allowedTools: [TOOL],
      toolName: TOOL,
      input: {},
      signal: new AbortController().signal,
      async authorize() {
        if (isRevoked) {
          throw new Error(TOKEN);
        }

        return Redacted.make(TOKEN);
      },
    };

    function safeFailure(error: unknown): boolean {
      return error instanceof Error && !error.message.includes(TOKEN) && error.cause === undefined;
    }

    await assert.rejects(readPersonalMcp(read), safeFailure);
    assert.equal(hasCalled, false);
    annotations = { readOnlyHint: true };
    assert.equal(await readPersonalMcp(read), 'fixture');

    result = { content: [{ type: 'text', text: 'λ'.repeat(10_000) }] };
    assert.doesNotMatch(await readPersonalMcp(read), /λ/u);

    result = { content: [{ type: 'text', text: TOKEN }] };
    await assert.rejects(readPersonalMcp(read), safeFailure);
    result = { isError: true, content: [{ type: 'text', text: TOKEN }] };
    await assert.rejects(readPersonalMcp(read), safeFailure);

    hasCalled = false;
    await assert.rejects(readPersonalMcp({ ...read, allowedTools: [] }), safeFailure);
    revokeOnDiscovery = true;
    await assert.rejects(readPersonalMcp(read), safeFailure);
    assert.equal(hasCalled, false);
  },
);
