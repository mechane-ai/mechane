import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProgramFixture } from './fixtures/program-worker.ts';

const fixture = `
  import { runProgram } from '../src/programs/loader.ts';
  export default {
    async fetch(request, env) {
      const { source, input } = await request.json();
      const output = await runProgram({ loader: env.MECHANE_PROGRAM_LOADER, source, input });
      return Response.json(output);
    }
  };
`;

const probe = `
  import { env } from 'cloudflare:workers';
  export default async function run(input) {
    const previous = globalThis.previous;
    globalThis.previous = input;
    try {
      await fetch('https://outside.test/');
      return 'network available';
    } catch {
      return { input, previous: previous ?? null, bindings: Object.keys(env) };
    }
  }
`;

void test('a program can read only its own invocation data', { timeout: 15000 }, async (context) => {
  const contents = await compileProgramFixture({ fixture });
  const outbound: Array<string> = [];
  const options = convertV4MiniflareOptions({
    cf: {},
    compatibilityDate: '2026-10-28',
    compatibilityFlags: ['nodejs_compat'],
    modules: [{ type: 'ESModule', path: 'worker.mjs', contents }],
    bindings: { HOST_SECRET: 'private' },
    workerLoaders: { MECHANE_PROGRAM_LOADER: {} },
    outboundService(request) {
      outbound.push(request.url);

      return new Response();
    },
  });
  const runtime = new Miniflare(options);
  context.after(async () => await runtime.dispose());

  for (const input of ['first workspace', 'second workspace']) {
    const response = await runtime.dispatchFetch('https://server.test/', {
      method: HttpMethod.Post,
      body: JSON.stringify({ source: probe, input }),
    });

    assert.equal(response.status, HttpStatusCode.Ok);
    assert.deepEqual(await response.json(), { input, previous: null, bindings: [] });
  }

  assert.deepEqual(outbound, []);
});
