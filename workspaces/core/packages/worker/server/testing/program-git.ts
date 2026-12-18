import { HttpStatusCode } from '@mechane/records';
import { Miniflare } from 'miniflare';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileProgramFixture } from './fixtures/program-worker.ts';

const fixture = `
  import { readProgram, saveProgram } from '../src/programs/git.ts';

  export default { async fetch(request, env) {
    const location = { git: env.MECHANE_PROGRAMS, workspaceId: 'workspace', agentId: 'agent', name: 'report' };
    const draft = { ...location, source: 'export default () => "π"', parentCommitId: null };
    const first = await saveProgram(draft);
    const second = await saveProgram({ ...draft, source: 'export default () => "revised"', parentCommitId: first.commitId });
    const retry = await saveProgram(draft);

    const result = await readProgram({ ...location, ...first });
    const refused = async (fields) => {
      try {
        await readProgram({ ...location, ...first, ...fields });
        return false;
      } catch (error) {
        return error._tag === 'ServiceUnavailable';
      }
    };
    return Response.json({
      result,
      replayed: first.commitId === retry.commitId,
      wrongDigest: await refused({ digest: second.digest }),
      wrongAgent: await refused({ agentId: 'other' }),
    });
  } };
`;

void test(
  'program revisions recover the same private source after a later save and a retry',
  { timeout: 60000 },
  async (context) => {
    const contents = await compileProgramFixture({ fixture });

    const runtime = new Miniflare({
      cf: {},
      workers: [
        {
          config: {
            name: 'programs',
            compatibilityDate: '2026-10-28',
            compatibilityFlags: ['nodejs_compat'],
            env: { MECHANE_PROGRAMS: { type: 'artifacts', namespace: 'fixture', dev: { remote: false } } },
            manifest: {
              mainModule: 'worker.mjs',
              modulesRoot: import.meta.dirname,
              modules: { 'worker.mjs': { type: 'esm', contents } },
            },
          },
        },
      ],
    });

    context.after(async () => await runtime.dispose());

    const response = await runtime.dispatchFetch('https://server.test/');
    const body = await response.text();

    assert.equal(response.status, HttpStatusCode.Ok, body);
    assert.deepEqual(JSON.parse(body), {
      result: 'export default () => "π"',
      replayed: true,
      wrongDigest: true,
      wrongAgent: true,
    });
  },
);
