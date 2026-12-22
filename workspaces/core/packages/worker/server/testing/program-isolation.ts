import {
  bearerAuthorization,
  PROGRAM_INPUT_MAX_BYTES,
  PROGRAM_OUTPUT_MAX_BYTES,
  ProgramRunId,
  TOKEN_RANDOM_BYTES,
  TokenPrefix,
} from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { compileProgramFixture } from './fixtures/program-worker.ts';

const revision = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const probe = `
  import { env } from 'cloudflare:workers';
  const network = await fetch('https://outside.test/').then(() => true, () => false);

  export default function run(input) {
    if (input === null) return null;
    if (input.secret) throw new Error(input.secret);
    if (input.expand) return 'π'.repeat(${PROGRAM_OUTPUT_MAX_BYTES});
    const previous = globalThis.previous;
    globalThis.previous = input;
    return { input, previous: previous ?? null, bindings: Object.keys(env), network };
  }
`;

const fixture = `
  import { Option } from 'effect';
  import { createHash } from 'node:crypto';
  import { createExoProgramOperation } from '../src/control/exo-program.ts';
  import { createProtocolHandler } from '../src/http/protocol.ts';
  import { createProgramService } from '../src/programs/service.ts';

  const source = ${JSON.stringify(probe)};
  const revision = { revision: '${revision}', digest: createHash('sha256').update(source).digest('hex') };
  const git = { get: async () => ({ readFile: async () => new Blob([source]), [Symbol.dispose]() {} }) };
  const records = {
    revision: async () => revision,
    begin: async () => {},
    pin: async () => ({
      agentId: 'agent_example', principalId: 'owner', revision, receipt: { finishedAt: Option.none() },
    }),
    finish: async ({ runId, revision, output, error }) => ({ runId, revision, output, error: Option.fromNullishOr(error) }),
  };

  export default {
    async fetch(request, env) {
      const programs = createProgramService({ records, git, loader: env.MECHANE_PROGRAM_LOADER });
      if (new URL(request.url).pathname === '/test') {
        const example = await request.json();
        const result = await programs.test({ name: 'example', revision: revision.revision, ...example });
        return Response.json({ passed: Option.isNone(result.error) });
      }
      const handle = createProtocolHandler({ execute: createExoProgramOperation(programs), limitPublicRequest: async () => {} });
      return await handle(request);
    }
  };
`;

const programUrl =
  'https://server.test/api/v1/workspaces/11111111-1111-4111-8111-111111111111/sessions/sesn_example/exo-programs';
const token = TokenPrefix.ExoWake + randomBytes(TOKEN_RANDOM_BYTES).toString('base64url');
const credential = bearerAuthorization({ token });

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

  function execute(body: object): ReturnType<Miniflare['dispatchFetch']> {
    return runtime.dispatchFetch(programUrl, {
      method: HttpMethod.Post,
      headers: { [HttpHeader.Authorization]: credential },
      body: JSON.stringify(body),
    });
  }

  for (const input of ['first workspace', 'second workspace']) {
    const target = { name: 'example', run_id: ProgramRunId.make(crypto.randomUUID()) };
    const response = await execute({ ...target, input });
    const output = { input, previous: null, bindings: [], network: false };

    assert.equal(response.status, HttpStatusCode.Ok);
    assert.deepEqual(await response.json(), { ...target, revision, output });
  }

  assert.deepEqual(outbound, []);

  const secret = 'synthetic-private-value';

  for (const fields of [
    { input: { secret } },
    { input: { expand: true } },
    { input: 'π'.repeat(PROGRAM_INPUT_MAX_BYTES) },
    { input: null, agent_id: 'agent_foreign' },
  ]) {
    const response = await execute({ name: 'example', run_id: ProgramRunId.make(crypto.randomUUID()), ...fields });

    assert.equal(response.status, HttpStatusCode.BadRequest);

    const problem = await response.text();

    assert.equal(problem.includes(secret), false);
  }

  await context.test('a failed or incorrect calculation cannot pass an expected null result', async () => {
    for (const input of [null, 'unexpected', { secret }]) {
      const response = await runtime.dispatchFetch('https://server.test/test', {
        method: HttpMethod.Post,
        body: JSON.stringify({ input, expectedOutput: null }),
      });

      assert.deepEqual(await response.json(), { passed: input === null });
    }
  });
});
