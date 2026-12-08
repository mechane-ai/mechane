import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { createFile, PrivateMode, replaceFile } from '@mechane/program';
import { REVIEW_CLIENT_TOKEN_PATTERN } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId, RoutineId, WorkspaceId } from '@mechane/records';
import { Effect, Option, Redacted, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { mkdir, realpath } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { checkUnusedPrivateFilePath } from './check-unused-private-file-path.ts';
import { readPrivateApprovalFile } from './read-private-approval-file.ts';

const PROFILE_READ_REASON = 'Pair this host or use a private wake review profile owned by this user';

const TOKEN_PATTERN = Schema.isPattern(REVIEW_CLIENT_TOKEN_PATTERN);
const ReviewToken = Schema.String.check(TOKEN_PATTERN);

const PairingRequest = Schema.Struct({
  agentId: ManagedAgentId,
  userCode: Schema.NonEmptyString,
  expiresAt: Schema.DateTimeUtcFromString,
});

const PendingPairing = Schema.optionalKey(PairingRequest);

const ReviewProfile = Schema.Struct({
  origin: Schema.String,
  workspaceId: WorkspaceId,
  sessionId: ManagedSessionId,
  pairId: RoutineId,
  credential: Schema.RedactedFromValue(ReviewToken),
  pending: PendingPairing,
});

const ReviewProfileJson = Schema.fromJsonString(ReviewProfile);

export type ReviewProfile = typeof ReviewProfile.Type;

type ProfileSelection = {
  readonly configurationRoot: string;
  readonly origin: URL;
  readonly sessionId: ManagedSessionId;
  readonly selectedWorkspaceId: Option.Option<WorkspaceId>;
  readonly reviewFile: Option.Option<string>;
};

type ProfilePath = { readonly path: string };

type StoredReviewProfile = ProfilePath & { readonly previous: Option.Option<ReviewProfile> };
type ProfileWrite = StoredReviewProfile & { readonly profile: ReviewProfile };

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
): Effect.fn.Return<StoredReviewProfile, CredentialsFailed> {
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
  const folder = dirname(path);
  const unavailable = new CredentialsFailed({ step: CredentialsStep.Write, path, reason: PROFILE_READ_REASON });

  const realFolder = yield* Effect.tryPromise({
    try: () => realpath(folder),
    catch: () => new CredentialsFailed({ step: CredentialsStep.Read, path, reason: PROFILE_READ_REASON }),
  });

  if (realFolder !== folder) {
    return yield* unavailable;
  }

  const existing = yield* Effect.try({
    try: () => lstatSync(path, { throwIfNoEntry: false }),
    catch: () => new CredentialsFailed({ step: CredentialsStep.Read, path, reason: PROFILE_READ_REASON }),
  });

  const status = Option.fromNullishOr(existing);

  if (Option.isSome(status)) {
    const profile = yield* loadReviewProfile(selection);

    return { path, previous: Option.some(profile) };
  }

  yield* checkUnusedPrivateFilePath({ targetFile: path });

  return { path, previous: Option.none() };
});

export const saveReviewProfile = Effect.fn('saveReviewProfile')(function* ({
  path,
  profile,
  previous,
}: ProfileWrite): Effect.fn.Return<void, CredentialsFailed> {
  const contents = Schema.encodeSync(ReviewProfileJson)(profile);

  const file = { path, contents: `${contents}\n`, mode: PrivateMode.File };

  if (Option.isSome(previous)) {
    const prior = previous.value;

    const acceptPrior = Effect.fn('acceptPrior')(function* (): Effect.fn.Return<void, CredentialsFailed> {
      const current = yield* decodeReviewProfile({ path });

      if (current.pairId !== prior.pairId || Redacted.value(current.credential) !== Redacted.value(prior.credential)) {
        return yield* new CredentialsFailed({
          step: CredentialsStep.Write,
          path,
          reason: 'The wake review profile changed',
        });
      }
    });

    const accept = Option.some(acceptPrior);

    yield* replaceFile({ ...file, accept }).pipe(Effect.mapError(({ step }) => profileWriteFailure({ path, step })));

    return;
  }

  yield* createFile(file).pipe(Effect.mapError(({ step }) => profileWriteFailure({ path, step })));
});

type ProfileWriteFailure = ProfilePath & { readonly step: (typeof CredentialsStep)[keyof typeof CredentialsStep] };

function profileWriteFailure({ path, step }: ProfileWriteFailure): CredentialsFailed {
  return new CredentialsFailed({ step, path, reason: 'Could not save the private wake review profile' });
}

const decodeReviewProfile = Effect.fn('decodeReviewProfile')(function* ({
  path,
}: ProfilePath): Effect.fn.Return<ReviewProfile, CredentialsFailed> {
  const text = yield* readPrivateApprovalFile({ path, reason: PROFILE_READ_REASON });

  return yield* Schema.decodeUnknownEffect(ReviewProfileJson)(text).pipe(
    Effect.mapError(
      () =>
        new CredentialsFailed({
          step: CredentialsStep.Decode,
          path,
          reason: 'The private wake review profile is invalid',
        }),
    ),
  );
});

export const loadReviewProfile = Effect.fn('loadReviewProfile')(function* (
  selection: ProfileSelection,
): Effect.fn.Return<ReviewProfile, CredentialsFailed> {
  const path = profilePath(selection);
  const profile = yield* decodeReviewProfile({ path });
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
