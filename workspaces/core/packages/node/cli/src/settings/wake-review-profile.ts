import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { createFile, PrivateMode } from '@mechane/program';
import { REVIEW_CLIENT_TOKEN_PATTERN } from '@mechane/protocol';
import { BYTES_PER_KIBIBYTE, ManagedSessionId, RoutineId, WorkspaceId } from '@mechane/records';
import { Effect, Option, Schema } from 'effect';
import type { Scope } from 'effect';
import { createHash } from 'node:crypto';
import { constants, mkdir, open } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { checkUnusedPrivateFilePath } from './check-unused-private-file-path.ts';

const PROFILE_MAX_BYTES = 8 * BYTES_PER_KIBIBYTE;
const FILE_MODE_RANGE = 0o1000;
const OPEN_PROFILE_FLAGS = constants.O_RDONLY + constants.O_NOFOLLOW + constants.O_NONBLOCK;
const PROFILE_READ_REASON = 'Pair this host or use a private wake review profile owned by this user';

const TOKEN_PATTERN = Schema.isPattern(REVIEW_CLIENT_TOKEN_PATTERN);
const ReviewToken = Schema.String.check(TOKEN_PATTERN);

const ReviewProfile = Schema.Struct({
  origin: Schema.String,
  workspaceId: WorkspaceId,
  sessionId: ManagedSessionId,
  pairId: RoutineId,
  credential: Schema.RedactedFromValue(ReviewToken),
});

const ReviewProfileJson = Schema.fromJsonString(ReviewProfile);

type ReviewProfile = typeof ReviewProfile.Type;

type ProfileSelection = {
  readonly configurationRoot: string;
  readonly origin: URL;
  readonly sessionId: ManagedSessionId;
  readonly selectedWorkspaceId: Option.Option<WorkspaceId>;
  readonly reviewFile: Option.Option<string>;
};

type ProfilePath = { readonly path: string };

type ProfileWrite = ProfilePath & { readonly profile: ReviewProfile };

type ProfileRoot = Pick<ProfileSelection, 'configurationRoot'>;

function profileFolder({ configurationRoot }: ProfileRoot): string {
  return join(configurationRoot, 'mechane', 'wake-review');
}

function profilePath({ configurationRoot, origin, sessionId, reviewFile }: ProfileSelection): string {
  if (Option.isSome(reviewFile)) {
    return resolve(reviewFile.value);
  }

  const folder = profileFolder({ configurationRoot });
  const scope = JSON.stringify([origin.origin, sessionId]);
  const key = createHash('sha256').update(scope).digest('hex');

  return join(folder, `${key}.json`);
}

export const prepareReviewProfile = Effect.fn('prepareReviewProfile')(function* (
  selection: ProfileSelection,
): Effect.fn.Return<string, CredentialsFailed> {
  if (Option.isNone(selection.reviewFile)) {
    const folder = profileFolder(selection);

    yield* Effect.tryPromise({
      try: () => mkdir(folder, { recursive: true, mode: PrivateMode.Folder }),
      catch: () =>
        new CredentialsFailed({
          step: CredentialsStep.CreateFolder,
          path: folder,
          reason: 'Could not create the private wake review profile directory',
        }),
    });
  }

  const path = profilePath(selection);

  return yield* checkUnusedPrivateFilePath({ targetFile: path });
});

export const saveReviewProfile = Effect.fn('saveReviewProfile')(function* ({
  path,
  profile,
}: ProfileWrite): Effect.fn.Return<void, CredentialsFailed> {
  const contents = Schema.encodeSync(ReviewProfileJson)(profile);

  yield* createFile({ path, contents: `${contents}\n`, mode: PrivateMode.File }).pipe(
    Effect.mapError(
      ({ step }) => new CredentialsFailed({ step, path, reason: 'Could not save the private wake review profile' }),
    ),
  );
});

const readProfileText = Effect.fn('readProfileText')(function* ({
  path,
}: ProfilePath): Effect.fn.Return<string, CredentialsFailed, Scope.Scope> {
  const reading = { step: CredentialsStep.Read, path, reason: PROFILE_READ_REASON };

  const opened = Effect.tryPromise({
    try: () => open(path, OPEN_PROFILE_FLAGS),
    catch: () => new CredentialsFailed(reading),
  });

  const file = yield* Effect.acquireRelease(opened, (handle) =>
    Effect.tryPromise({ try: () => handle.close(), catch: () => new CredentialsFailed(reading) }).pipe(Effect.orDie),
  );

  const fileStatus = yield* Effect.tryPromise({ try: () => file.stat(), catch: () => new CredentialsFailed(reading) });

  const getOwnerId = Option.fromNullishOr(process.getuid);
  const isOwned = Option.isNone(getOwnerId) || fileStatus.uid === getOwnerId.value();
  const hasPrivateMode = fileStatus.mode % FILE_MODE_RANGE === PrivateMode.File;
  const hasSafeSize = fileStatus.size <= PROFILE_MAX_BYTES;
  const hasPrivateOwner = isOwned && hasPrivateMode;

  if (!fileStatus.isFile() || !hasPrivateOwner || !hasSafeSize) {
    return yield* new CredentialsFailed(reading);
  }

  return yield* Effect.tryPromise({ try: () => file.readFile('utf8'), catch: () => new CredentialsFailed(reading) });
}, Effect.scoped);

export const loadReviewProfile = Effect.fn('loadReviewProfile')(function* (
  selection: ProfileSelection,
): Effect.fn.Return<ReviewProfile, CredentialsFailed> {
  const path = profilePath(selection);

  const text = yield* readProfileText({ path });

  const profile = yield* Schema.decodeUnknownEffect(ReviewProfileJson)(text).pipe(
    Effect.mapError(
      () =>
        new CredentialsFailed({
          step: CredentialsStep.Decode,
          path,
          reason: 'The private wake review profile is invalid',
        }),
    ),
  );

  const { origin, sessionId, selectedWorkspaceId } = selection;
  const hasScope = profile.origin === origin.origin && profile.sessionId === sessionId;
  const hasWorkspace = Option.isNone(selectedWorkspaceId) || profile.workspaceId === selectedWorkspaceId.value;

  if (!hasScope || !hasWorkspace) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Read,
      path,
      reason: 'The wake review profile belongs to another origin, workspace, or session',
    });
  }

  return profile;
});
