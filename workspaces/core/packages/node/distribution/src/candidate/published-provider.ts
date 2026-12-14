import { writeDiagnostic } from '@mechane/program';
import { GitCommit } from '@mechane/records';
import { Schema } from 'effect';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_FOLDER, SOURCE_FOLDER } from '../constants.ts';

const PROVIDER_REPOSITORY = 'mechane-ai/terraform-provider-mechane';

const PROVIDER_CHECK_INPUTS = [
  '.config/bootstrap.sh',
  '.config/mise-release.sh',
  '.github/actions/bootstrap-mise',
  '.github/actions/setup',
  '.github/workflows/runtime-candidate.yml',
  'mise.lock',
  'mise.toml',
  'workspaces/core/infrastructure',
  'workspaces/core/mise.toml',
] as const;

const PROVIDER_DIRECTORY = 'workspaces/core/infrastructure/provider';
const PROVIDER_OVERLAYS: ReadonlySet<string> = new Set(['LICENSE', 'NOTICE', 'PUBLISHING.md']);
const TAG = /^v\d+\.\d+\.\d+$/;

export const PublishedProvider = Schema.Struct({
  provider_commit: GitCommit,
  provider_tag: Schema.String.check(Schema.isPattern(TAG)),
});

export type PublishedProvider = typeof PublishedProvider.Type;

const Release = Schema.Struct({
  immutable: Schema.Literal(true),
  draft: Schema.Literal(false),
  tag_name: Schema.String,
  body: Schema.NullOr(Schema.String),
});

function gh(args: ReadonlyArray<string>): string {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 20_000 });
}

function git(args: ReadonlyArray<string>): string {
  return execFileSync('git', ['-C', SOURCE_FOLDER, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function release(repository: string, tag: string): typeof Release.Type {
  const metadata = Schema.decodeUnknownSync(Release)(
    JSON.parse(gh(['api', `repos/${repository}/releases/tags/${tag}`])),
  );

  if (metadata.tag_name !== tag) {
    throw new Error('released tag differs from the selected tag');
  }

  return metadata;
}

function providerTree(commit: string): ReadonlyArray<string> {
  const commitRoute = `repos/${PROVIDER_REPOSITORY}/git/commits/${commit}`;
  const sha = gh(['api', commitRoute, '--jq', '.tree.sha']).trim();

  if (!Schema.is(GitCommit)(sha)) {
    throw new Error('provider commit has no exact Git tree');
  }

  const Tree = Schema.Struct({
    truncated: Schema.Literal(false),
    tree: Schema.Array(
      Schema.Struct({ type: Schema.String, path: Schema.String, mode: Schema.String, sha: Schema.String }),
    ),
  });

  const remote = Schema.decodeUnknownSync(Tree)(
    JSON.parse(gh(['api', `repos/${PROVIDER_REPOSITORY}/git/trees/${sha}?recursive=1`])),
  );

  return remote.tree
    .filter(({ type, path }) => type !== 'tree' && !PROVIDER_OVERLAYS.has(path))
    .map(({ mode, type, sha: blob, path }) => `${mode} ${type} ${blob}\t${path}`)
    .toSorted();
}

/** Selects the signed provider built from unchanged provider inputs in an earlier qualified release. */
export function selectPublishedProvider(source: string | undefined): PublishedProvider | null {
  if (!Schema.is(GitCommit)(source)) {
    return null;
  }

  try {
    git(['merge-base', '--is-ancestor', source, 'HEAD']);
    git(['diff', '--quiet', source, 'HEAD', '--', ...PROVIDER_CHECK_INPUTS]);

    const metadata = Schema.decodeUnknownSync(Schema.Struct({ version: Schema.String }))(
      JSON.parse(readFileSync(join(CORE_FOLDER, 'infrastructure/provider/release.json'), 'utf8')),
    );

    const tag = `v${metadata.version}`;

    if (!TAG.test(tag)) {
      throw new Error('checkout has no exact provider version');
    }

    const provider = release(PROVIDER_REPOSITORY, tag);
    const commit = /^Public source: (.+)$/m.exec(provider.body ?? '')?.[1];
    const tagged = gh(['api', `repos/${PROVIDER_REPOSITORY}/commits/${tag}`, '--jq', '.sha']).trim();

    if (!Schema.is(GitCommit)(commit) || tagged !== commit) {
      throw new Error('provider release and tag name different source commits');
    }

    const current = git(['ls-tree', '-r', `HEAD:${PROVIDER_DIRECTORY}`])
      .trimEnd()
      .split('\n')
      .toSorted();

    if (JSON.stringify(current) !== JSON.stringify(providerTree(commit))) {
      throw new Error('published provider source differs from the qualification checkout');
    }

    return { provider_commit: commit, provider_tag: tag };
  } catch (error) {
    let reason = 'missing release evidence';

    if (error instanceof Error) {
      reason = error.message.split('\n')[0] ?? reason;
    }

    writeDiagnostic({
      program: 'distribution',
      line: `Published provider unavailable; verifying from source (${reason})`,
    });

    return null;
  }
}
