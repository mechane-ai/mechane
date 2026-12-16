import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const grep = spawnSync('git', ['grep', '--untracked', '--no-color', '-InziwE', 'mechane|elements'], {
  cwd: root,
  encoding: 'utf8',
  maxBuffer: 16 * 1024 * 1024,
  stdio: ['ignore', 'pipe', 'inherit'],
});

if (grep.error) throw grep.error;
if (grep.status === 1) process.exit(0);
if (grep.status !== 0) throw new Error(`git grep failed (${grep.signal ?? grep.status})`);

// Strip only identifiers, attributions and upstream names whose original spelling is significant.
const exceptions = new Map([
  ['NOTICE', /^Copyright 2026 [M]echane contributors\r?$/],
  ['.config/public/NOTICE', /^Copyright 2026 [M]echane contributors\r?$/],
  ['.config/provider-public/NOTICE', /^Copyright 2026 [M]echane contributors\r?$/],
  ['workspaces/core/licenses/apache-2.0.js', /^Copyright 2026 [M]echane contributors\r?$/],
  ['.config/provider-publication-release.mts', /[M]echane Engineering <engineering@mechane\.ai>/g],
  ['.config/provider-publication.md', /[M]echane Engineering <engineering@mechane\.ai>/g],
  ['.context/index.md', /AI [E]lements/g],
  ['.context/research/ui-expansion.md', /\b(?:shadcn AI|AI SDK) [E]lements\b/g],
  ['workspaces/core/docs/ui-ai.md', /\bshadcn AI [E]lements\b/g],
  ['workspaces/core/docs/ui-capability-proposal.md', /\b(?:shadcn AI|Legacy AI) [E]lements\b/g],
  [
    'workspaces/core/infrastructure/provider/internal/provider/worker_release_plan.go',
    /\b(?:plan\.DurableObjectBindings|state\.DurableObjectNamespaces)\.[E]lements\(\)/g,
  ],
  [
    'workspaces/core/infrastructure/provider/internal/provider/worker_release_test.go',
    /\bresult\.DurableObjectNamespaces\.[E]lements\(\)/g,
  ],
  [
    'workspaces/core/packages/worker/managed-store/src/store/managed/installed-environment-schema.ts',
    /\b(?:NEW\.creator_id|creator_id), '[M]echane sandbox'(?=\);|\r?$)/g,
  ],
]);

// The NUL-delimited fields keep filenames unambiguous even when they contain colons or newlines.
for (const [, path, line, source] of grep.stdout.matchAll(/([^\0]+)\0(\d+)\0([^\n]*)\n/g)) {
  if (path === undefined || line === undefined || source === undefined) throw new Error('Invalid git grep record');
  const exception = exceptions.get(path);
  const copy = exception ? source.replace(exception, ' ') : source;
  for (const [brand] of copy.matchAll(/\b(?:mechane|elements)\b/gi)) {
    const lowercase = brand.toLowerCase();
    if (brand === lowercase) continue;
    console.error(`${path}:${line}: spell "${brand}" as "${lowercase}".`);
    process.exitCode = 1;
  }
}
