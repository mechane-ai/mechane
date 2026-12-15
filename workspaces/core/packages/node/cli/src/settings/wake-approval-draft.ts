import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { createFile, PrivateMode } from '@mechane/program';
import { EXO_WAKE_TOKEN_PATTERN, ExoWakeGrantDays } from '@mechane/protocol';
import { ManagedSessionId, RoutineId, SHA256_PATTERN, WorkspaceId } from '@mechane/records';
import { Effect, Option, Schema } from 'effect';
import { lstatSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { readPrivateApprovalFile } from './read-private-approval-file.ts';

const WakeTokenPattern = Schema.isPattern(EXO_WAKE_TOKEN_PATTERN);
const WakeToken = Schema.String.check(WakeTokenPattern);

const CommandHash = Schema.String.check(Schema.isPattern(SHA256_PATTERN));

const Draft = Schema.Struct({
  origin: Schema.String,
  workspaceId: WorkspaceId,
  sessionId: ManagedSessionId,
  grantDays: ExoWakeGrantDays,
  renewGrantId: Schema.optionalKey(RoutineId),
  commandHash: Schema.optionalKey(CommandHash),
  credential: Schema.RedactedFromValue(WakeToken),
});

const DraftJson = Schema.fromJsonString(Draft);
const READ_REASON = 'Use a private wake approval receipt owned by this user';

export type WakeApprovalDraft = typeof Draft.Type;
type DraftPath = { readonly targetFile: string };
type DraftWrite = DraftPath & { readonly draft: WakeApprovalDraft };

export const loadWakeApprovalDraft = Effect.fn('loadWakeApprovalDraft')(function* ({
  targetFile,
}: DraftPath): Effect.fn.Return<Option.Option<WakeApprovalDraft>, CredentialsFailed> {
  const path = `${targetFile}.pending`;

  const status = yield* Effect.try({
    try: () => lstatSync(path, { throwIfNoEntry: false }),
    catch: () => new CredentialsFailed({ step: CredentialsStep.Read, path, reason: READ_REASON }),
  });

  const existing = Option.fromNullishOr(status);

  if (Option.isNone(existing)) {
    return Option.none();
  }

  const text = yield* readPrivateApprovalFile({ path, reason: READ_REASON });

  const draft = yield* Schema.decodeUnknownEffect(DraftJson)(text).pipe(
    Effect.mapError(() => new CredentialsFailed({ step: CredentialsStep.Decode, path, reason: READ_REASON })),
  );

  return Option.some(draft);
});

export const saveWakeApprovalDraft = Effect.fn('saveWakeApprovalDraft')(function* ({
  targetFile,
  draft,
}: DraftWrite): Effect.fn.Return<void, CredentialsFailed> {
  const path = `${targetFile}.pending`;
  const contents = Schema.encodeSync(DraftJson)(draft);

  yield* createFile({ path, contents: `${contents}\n`, mode: PrivateMode.File }).pipe(
    Effect.mapError(
      ({ step }) => new CredentialsFailed({ step, path, reason: 'Could not save the pending wake approval' }),
    ),
  );
});

export const clearWakeApprovalDraft = Effect.fn('clearWakeApprovalDraft')(function* ({
  targetFile,
}: DraftPath): Effect.fn.Return<void, CredentialsFailed> {
  const path = `${targetFile}.pending`;

  yield* Effect.tryPromise({
    try: () => rm(path, { force: true }),
    catch: () =>
      new CredentialsFailed({
        step: CredentialsStep.Remove,
        path,
        reason: 'Could not clear the wake approval receipt',
      }),
  });
});
