import { RecordId, SHA256_PATTERN } from '@mechane/records';
import {
  workspacePartName,
  WorkspaceManifest,
  workspaceRestorePart,
  workspaceRestoreSize,
  WorkspaceStep,
} from '@mechane/sandbox-wire';
import { Effect, Schema } from 'effect';
import type { Scope } from 'effect';
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { readBoundedWorkspaceFile } from '../archive-files/read-workspace-part.ts';
import type { ReadRestorePart } from '../archive-files/validated-workspace-part.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { GuestMisconfigured } from '../errors.ts';
import { openWorkspaceFolder } from '../workspace/open-workspace-folder.ts';
import { workspaceFilePath } from '../workspace/workspace-file-path.ts';
import { WORKSPACE_TRANSFER_TIMEOUT } from './constants.ts';
import { extractWorkspace } from './extract-workspace.ts';

export const VERIFY_WORKSPACE_ARGUMENT = 'verify-workspace';
const SYSTEM_PATH = '/usr/bin:/bin';
const Digest = Schema.String.check(Schema.isPattern(SHA256_PATTERN));
const ManifestJson = Schema.fromJsonString(WorkspaceManifest);
const Arguments = Schema.Union([
  Schema.Tuple([RecordId, Digest]),
  Schema.Tuple([RecordId, Digest, Schema.NonEmptyString, Digest]),
]);
const MODE_DIGITS = 4;

type CopyRoot = { readonly root: string };
type VerificationInput = CopyRoot & { readonly args: ReadonlyArray<string> };
type Proof = { readonly bytes: number; readonly mode: string };
type Summary = {
  readonly generation: RecordId;
  readonly manifestSha256: string;
  readonly bytes: number;
  readonly parts: number;
  readonly verifiedFile?: Proof;
};

export class WorkspaceVerificationFailed extends Schema.TaggedError<WorkspaceVerificationFailed>()(
  'WorkspaceVerificationFailed',
  {},
) {}

/** This entry point never binds a session, starts a listener, installs tools or activates the restored files. */
export const verifyPortableWorkspace = Effect.fn('verifyPortableWorkspace')(function* ({
  args,
  root,
}: VerificationInput): Effect.fn.Return<Summary, WorkspaceVerificationFailed> {
  const failure = new WorkspaceVerificationFailed({});

  const request = yield* Schema.decodeUnknownEffect(Arguments)(args).pipe(Effect.mapError(() => failure));

  return yield* restoreCopy({ root, request }).pipe(
    Effect.timeoutOrElse({ duration: WORKSPACE_TRANSFER_TIMEOUT, orElse: () => failure }),
    Effect.mapError(() => failure),
  );
});

type CopyInput = CopyRoot & { readonly request: typeof Arguments.Type };

const restoreCopy = Effect.fn('restoreCopy')(function* ({
  request,
  root,
}: CopyInput): Effect.fn.Return<
  Summary,
  WorkspaceFailed | GuestMisconfigured | WorkspaceVerificationFailed,
  Scope.Scope
> {
  const [generation, manifestSha256, relative, expected] = request;
  const snapshot = yield* readManifest({ root, generation, manifestSha256 });
  const { archive } = snapshot;
  const folder = yield* openWorkspaceFolder();
  const directory = workspaceFilePath({ folder, generation, file: '' });

  yield* Effect.tryPromise({ try: () => mkdir(directory), catch: () => new WorkspaceVerificationFailed({}) });

  const readPart: ReadRestorePart = (part) => {
    const source = workspaceRestorePart({ snapshot, part });
    const file = workspacePartName(source);

    return readPortableFile({ root, generation: source.snapshot.generation, file });
  };

  const staging = yield* extractWorkspace({ archive, generation, folder, readPart, home: folder, path: SYSTEM_PATH });
  const size = workspaceRestoreSize({ archive });
  const report = { generation, manifestSha256, ...size };

  if (relative === undefined || expected === undefined) {
    return report;
  }

  const verifiedFile = yield* verifyRestoredFile({ staging, relative, expected });

  return { ...report, verifiedFile };
}, Effect.scoped);

type ManifestInput = CopyRoot & Pick<Summary, 'generation' | 'manifestSha256'>;

const readManifest = Effect.fn('readManifest')(function* ({
  root,
  generation,
  manifestSha256,
}: ManifestInput): Effect.fn.Return<WorkspaceManifest, WorkspaceFailed | WorkspaceVerificationFailed> {
  const body = yield* readPortableFile({ root, generation, file: 'manifest.json' });
  const digest = createHash('sha256').update(body).digest('hex');

  if (digest !== manifestSha256) {
    return yield* new WorkspaceVerificationFailed({});
  }

  const text = new TextDecoder().decode(body);

  const snapshot = yield* Schema.decodeUnknownEffect(ManifestJson, { onExcessProperty: 'error' })(text).pipe(
    Effect.mapError(() => new WorkspaceVerificationFailed({})),
  );

  if (snapshot.generation !== generation) {
    return yield* new WorkspaceVerificationFailed({});
  }

  return snapshot;
});

type PortableFileInput = CopyRoot & { readonly generation: RecordId; readonly file: string };

const readPortableFile = Effect.fn('readPortableFile')(function* ({
  root,
  generation,
  file,
}: PortableFileInput): Effect.fn.Return<Uint8Array, WorkspaceFailed> {
  const path = workspaceFilePath({ folder: root, generation, file });
  const invalid = { generation, step: WorkspaceStep.Restore, reason: 'invalid portable file' };

  const valid = yield* Effect.tryPromise({
    try: () => isRegularFile({ path }),
    catch: () => new WorkspaceFailed(invalid),
  });

  if (!valid) {
    return yield* new WorkspaceFailed(invalid);
  }

  return yield* readBoundedWorkspaceFile({ path, generation });
});

type FilePath = { readonly path: string };

async function isRegularFile({ path }: FilePath): Promise<boolean> {
  const canonical = await realpath(path);
  const metadata = await lstat(path);

  return canonical === path && metadata.isFile();
}

type VerifyFileInput = { readonly staging: string; readonly relative: string; readonly expected: string };
type FileDigestInput = FilePath & { readonly signal: AbortSignal };

async function readFileDigest({ path, signal }: FileDigestInput): Promise<string> {
  const hash = createHash('sha256');
  const stream = createReadStream(path, { signal });

  await pipeline(stream, hash, { end: false, signal });

  return hash.digest('hex');
}

const verifyRestoredFile = Effect.fn('verifyRestoredFile')(function* ({
  staging,
  relative,
  expected,
}: VerifyFileInput): Effect.fn.Return<Proof, WorkspaceVerificationFailed> {
  const pieces = relative.split('/');

  if (pieces.some((piece) => piece === '' || piece === '.' || piece === '..')) {
    return yield* new WorkspaceVerificationFailed({});
  }

  const directory = yield* Effect.tryPromise({
    try: () => realpath(staging),
    catch: () => new WorkspaceVerificationFailed({}),
  });

  const path = join(directory, relative);
  const failure = new WorkspaceVerificationFailed({});

  const valid = yield* Effect.tryPromise({
    try: () => isRegularFile({ path }),
    catch: () => new WorkspaceVerificationFailed({}),
  });

  if (!valid) {
    return yield* failure;
  }

  const digest = yield* Effect.tryPromise({
    try: (signal) => readFileDigest({ path, signal }),
    catch: () => new WorkspaceVerificationFailed({}),
  });

  if (digest !== expected) {
    return yield* failure;
  }

  const metadata = yield* Effect.tryPromise({
    try: () => lstat(path),
    catch: () => new WorkspaceVerificationFailed({}),
  });

  return { bytes: metadata.size, mode: metadata.mode.toString(8).slice(-MODE_DIGITS) };
});
