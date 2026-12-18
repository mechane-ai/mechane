import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { MANAGED_PROVIDER_SCOPE_HEADER, ManagedSandboxWorkAction } from '@mechane/sandbox-wire';
import { build } from 'esbuild';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { builtinModules } from 'node:module';
import { test } from 'node:test';

const fixture = `
  import { Redacted } from 'effect';
  import { reconcileInstalledAllocations, waitForInstalledSession } from '../src/sandboxes/reconcile-installed.ts';

  export default { async fetch(request) {
    const session = { workspaceId: 'workspace', sessionId: 'sesn_test', environmentId: 'env_test' };
    const allocation = { ...session, generation: 3, agentId: 'agent_test', action: 'start', provider: 'cloudflare' };
    const diagnostic = { thread: 'primary', threadId: null, kind: 'worker', stage: 'result', exposure: 'unexposed',
      requestedAt: null, hasStartedDispatch: false, outcome: 'none', needsComputer: true, toolUseId: 'tool_test' };
    const sandbox = { provider: 'cloudflare', origin: 'https://sandbox.test', bearer: Redacted.make('test'), workerIdleMs: null };
    const resume = new URL(request.url).pathname === '/session' ? waitForInstalledSession : reconcileInstalledAllocations;
    const allocations = {
      status: async () => ({ ...allocation, state: 'active' }),
      due: async ({ release }) => release ? [] : [allocation],
      resumeStartup: async () => ({ workId: 'work_test', workSecret: 'original', runtimeSpec: null }),
      bindLaunch: async () => true,
    };
    const input = { ...session, configuration: { sandbox, toolOrigin: 'https://api.test' },
      store: { managed: { worker: { allocations } } }, maxRows: 1,
      sessions: { getByName: () => ({ fetch: async () => Response.json([diagnostic]) }) } };
    await resume(input);
    return new Response();
  } };`;

// Compile the fixture before timing the Worker startup and both retry paths.
const bundle = await build({
  stdin: { resolveDir: import.meta.dirname, contents: fixture },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd', 'worker', 'browser'],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire('/worker.mjs');" },
  external: ['cloudflare:*', 'node:*', ...builtinModules],
  write: false,
});
const [worker] = bundle.outputFiles;
assert.ok(worker !== undefined);
const contents = worker.text;

void test(
  'either startup claimant retries a transient refusal with the original work identity',
  { timeout: 15000 },
  async (context) => {
    const starts: Array<unknown> = [];
    const options = convertV4MiniflareOptions({
      cf: {},
      compatibilityDate: '2026-10-28',
      compatibilityFlags: ['nodejs_compat'],
      modules: [{ type: 'ESModule', path: 'worker.mjs', contents }],
      outboundService: async (request) => {
        if (request.method === HttpMethod.Head) {
          return new Response(null, {
            status: HttpStatusCode.NoContent,
            headers: { [MANAGED_PROVIDER_SCOPE_HEADER]: 'a'.repeat(64) },
          });
        }

        starts.push(await request.json());

        if (starts.length === 1) {
          return new Response(null, { status: HttpStatusCode.Unavailable });
        }

        return new Response(null, { status: HttpStatusCode.Accepted });
      },
    });
    const runtime = new Miniflare(options);
    context.after(async () => await runtime.dispose());

    const start = {
      action: ManagedSandboxWorkAction.Start,
      generation: 3,
      workId: 'work_test',
      workSecret: 'original',
    };

    for (const url of ['https://server.test/sweep', 'https://server.test/session']) {
      starts.length = 0;
      const response = await runtime.dispatchFetch(url);

      assert.equal(response.status, HttpStatusCode.Ok, await response.text());
      assert.equal(starts.length, 2);
      assert.partialDeepStrictEqual(starts, [start, start]);
    }
  },
);
