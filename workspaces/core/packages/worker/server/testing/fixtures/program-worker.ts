import { build } from 'esbuild';
import assert from 'node:assert/strict';
import { dirname } from 'node:path';

type CompileProgramFixtureInput = { readonly fixture: string };

export async function compileProgramFixture({ fixture }: CompileProgramFixtureInput): Promise<string> {
  const resolveDir = dirname(import.meta.dirname);
  const bundle = await build({
    stdin: { resolveDir, contents: fixture },
    bundle: true,
    format: 'esm',
    conditions: ['workerd', 'worker', 'browser'],
    external: ['cloudflare:*', 'node:*'],
    write: false,
  });
  const [worker] = bundle.outputFiles;

  assert.ok(worker !== undefined);

  return worker.text;
}
