import { CredentialsFailed } from '@mechane/cli-kernel';
import { createFile, PrivateMode } from '@mechane/program';
import type { ManagedSessionId, WorkspaceId } from '@mechane/records';
import { Effect, Option, Redacted } from 'effect';
import { checkUnusedPrivateFilePath } from '../../settings/check-unused-private-file-path.ts';

type WakeTargetPath = { readonly targetFile: string };

type WakeTargetFile = WakeTargetPath & {
  readonly workspaceId: WorkspaceId;
  readonly sessionId: ManagedSessionId;
  readonly credential: Redacted.Redacted;
  readonly commandDigest: Option.Option<string>;
};

export const writeWakeTargetFile = Effect.fn('writeWakeTargetFile')(function* ({
  targetFile,
  workspaceId,
  sessionId,
  credential,
  commandDigest: pin,
}: WakeTargetFile): Effect.fn.Return<void, CredentialsFailed> {
  const destination = yield* checkUnusedPrivateFilePath({ targetFile });

  const commandDigest = Option.getOrUndefined(pin);
  const token = Redacted.value(credential);
  const contents = JSON.stringify({ workspaceId, sessionId, credential: token, commandDigest });

  yield* createFile({ path: destination, contents: `${contents}\n`, mode: PrivateMode.File }).pipe(
    Effect.mapError(
      ({ step, path }) =>
        new CredentialsFailed({ step, path, reason: 'Could not create a new private wake target file' }),
    ),
  );
});
