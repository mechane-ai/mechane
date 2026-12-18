import {
  bearerAuthorization,
  PROGRAM_SOURCE_MAX_BYTES,
  ProgramName,
  ProgramRevisionId,
  ProgramSource,
  RequestInvalid,
  ServiceUnavailable,
} from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { Schema } from 'effect';
import { createHash } from 'node:crypto';
import { programPack } from './git-pack.ts';

export type ProgramGit = Pick<Artifacts, 'create' | 'get'>;

type ProgramLocation = {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly name: string;
  readonly git: ProgramGit | undefined;
};

type SaveProgram = ProgramLocation & { readonly source: string; readonly parentCommitId: string | null };

type ProgramCommit = { readonly commitId: string; readonly digest: string };
type OpenRepository = { readonly git: ProgramGit; readonly repository: string };
type Push = { readonly repository: ArtifactsRepo; readonly body: Uint8Array };
type RepositoryOperation<Result> = {
  readonly open: () => Promise<ArtifactsRepo>;
  readonly operation: (repository: ArtifactsRepo) => Promise<Result>;
};

const WRITE_TOKEN_SECONDS = 60;
const PUSH_TIMEOUT_MS = 15_000;
const MILLISECONDS_PER_SECOND = 1000;
const isName = Schema.is(ProgramName);
const isCommit = Schema.is(ProgramRevisionId);
const isSource = Schema.is(ProgramSource);

function repositoryName({ workspaceId, agentId }: ProgramLocation) {
  const owner = JSON.stringify([workspaceId, agentId]);

  return createHash('sha256').update(owner).digest('hex');
}

function modulePath(name: string) {
  return `${name}.js`;
}

function unavailable(): ServiceUnavailable {
  return new ServiceUnavailable({ reason: 'The program repository is unavailable.' });
}

async function withRepository<Result>({ open, operation }: RepositoryOperation<Result>): Promise<Result> {
  try {
    const repository = await open();

    try {
      return await operation(repository);
    } finally {
      repository[Symbol.dispose]();
    }
  } catch {
    throw unavailable();
  }
}

async function openRepository({ git, repository }: OpenRepository): Promise<ArtifactsRepo> {
  try {
    return await git.get(repository);
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'NOT_FOUND')) {
      throw unavailable();
    }
  }

  try {
    const created = await git.create(repository);

    await withRepository({
      open: () => git.get(repository),
      operation: async (initial) => await initial.revokeToken(created.token),
    });
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ALREADY_EXISTS')) {
      throw unavailable();
    }
  }

  return await git.get(repository);
}

async function push({ repository, body }: Push) {
  const { remote } = await repository.info();
  const token = await repository.createToken('write', WRITE_TOKEN_SECONDS);

  try {
    const response = await fetch(`${remote}/git-receive-pack`, {
      method: HttpMethod.Post,
      redirect: 'manual',
      signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
      headers: {
        [HttpHeader.Authorization]: bearerAuthorization({ token: token.plaintext }),
        [HttpHeader.ContentType]: MediaType.GitReceivePackRequest,
      },
      body,
    });

    await response.arrayBuffer();

    if (response.status !== HttpStatusCode.Ok) {
      throw unavailable();
    }
  } finally {
    await repository.revokeToken(token.id);
  }
}

export async function saveProgram(input: SaveProgram): Promise<ProgramCommit> {
  const { git, name, source, parentCommitId } = input;

  if (git === undefined) throw unavailable();

  if (!isName(name) || !isSource(source) || (parentCommitId !== null && !isCommit(parentCommitId))) {
    throw new RequestInvalid({ reason: 'Invalid program source or revision.' });
  }

  const digest = createHash('sha256').update(source).digest('hex');
  // Postgres chooses the head. A failed transaction can retry the same immutable tag
  // without orphaning another writer's accepted revision or advancing a Git branch.
  const tag = `${name}/${parentCommitId ?? 'root'}-${digest}`;
  const timestampSeconds = Math.floor(Date.now() / MILLISECONDS_PER_SECOND);

  return await withRepository({
    open: () => openRepository({ git, repository: repositoryName(input) }),
    operation: async (repository) => {
      const { body, treeHash } = programPack({
        path: modulePath(name),
        source,
        parentCommitId,
        timestampSeconds,
        ref: `refs/tags/${tag}`,
      });

      await push({ repository, body });

      // A rejected retry can also return HTTP 200. Verify the winning commit by short tag,
      // since hosted Artifacts returns an empty log for the full refs/tags/ path.
      const [stored] = await repository.log({ ref: tag, limit: 1 });

      if (stored?.treeHash !== treeHash || !isCommit(stored.hash)) {
        throw unavailable();
      }

      if (stored.parents.length > 1 || (stored.parents[0] ?? null) !== parentCommitId) {
        throw unavailable();
      }

      return { commitId: stored.hash, digest };
    },
  });
}

export async function readProgram(input: ProgramLocation & ProgramCommit): Promise<string> {
  const { git, name, commitId, digest } = input;

  if (git === undefined || !isName(name) || !isCommit(commitId)) throw unavailable();

  return await withRepository({
    open: () => git.get(repositoryName(input)),
    operation: async (repository) => {
      const file = await repository.readFile({ ref: commitId, path: modulePath(name) });

      if (file === null || file.size > PROGRAM_SOURCE_MAX_BYTES) throw unavailable();

      const bytes = await file.arrayBuffer();
      const decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);

      if (!isSource(decoded) || createHash('sha256').update(new Uint8Array(bytes)).digest('hex') !== digest) {
        throw unavailable();
      }

      return decoded;
    },
  });
}
