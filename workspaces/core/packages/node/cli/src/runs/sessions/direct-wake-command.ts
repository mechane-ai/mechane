import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import type { CommandResult, RunInput } from '@mechane/cli-kernel';
import type { ClientFailure } from '@mechane/client';
import { sha256Hex } from '@mechane/program';
import { canonicalExecutionAccess, ExecutionAccess, RestrictedCommand } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import { ManagedAgentId, PrincipalId, RoutineId, wireStruct } from '@mechane/records';
import { DateTime, Effect, Option, Schema } from 'effect';
import type { Redacted } from 'effect';
import { readFile } from 'node:fs/promises';
import { clearWakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import type { WakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import { writeWakeTargetFile } from './wake-target-file.ts';

const DirectCommand = wireStruct({
  fields: {
    agentId: ManagedAgentId,
    granteePrincipalId: PrincipalId,
    replaceGrantId: Schema.optionalKey(RoutineId),
    variables: ExecutionAccess.to.fields.variables,
    script: RestrictedCommand.to.fields.script,
    secrets: RestrictedCommand.to.fields.secrets,
  },
});

export type DirectCommand = typeof DirectCommand.Type;
const DirectCommandJson = Schema.fromJsonString(DirectCommand);
type ReviewedCommand = { readonly command: DirectCommand; readonly commandHash: string };
type WakeInput = RunInput<'session wake-authorize'>;

export const readDirectWakeCommand = Effect.fn('readDirectWakeCommand')(function* ({
  directCommandFile,
  renewGrantId,
}: WakeInput['input']): Effect.fn.Return<Option.Option<ReviewedCommand>, CredentialsFailed> {
  if (directCommandFile === undefined) {
    return Option.none();
  }

  const path = directCommandFile;

  if (renewGrantId !== undefined) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path,
      reason: 'Renewal keeps the installed command. Use a fresh grant to install a command',
    });
  }

  const contents = yield* Effect.tryPromise({
    try: () => readFile(path),
    catch: () =>
      new CredentialsFailed({ step: CredentialsStep.Read, path, reason: 'Could not read the reviewed command' }),
  });

  const decoder = new TextDecoder('utf-8', { fatal: true });
  const text = yield* Effect.try({
    try: () => decoder.decode(contents),
    catch: () => new CredentialsFailed({ step: CredentialsStep.Decode, path, reason: 'Use a UTF-8 command file' }),
  });

  const command = yield* Schema.decodeUnknownEffect(DirectCommandJson, { onExcessProperty: 'error' })(text).pipe(
    Effect.mapError(
      () =>
        new CredentialsFailed({
          step: CredentialsStep.Decode,
          path,
          reason: 'Provide valid agent_id, grantee_principal_id, variables, script and secret references in secrets',
        }),
    ),
  );

  const commandHash = sha256Hex({ contents });

  return Option.some({ command, commandHash });
});

type WakeGrant = OperationOutput<typeof catalog.inspectExoWake>;
type VerifyWakeGrant = {
  readonly call: WakeInput['call'];
  readonly draft: WakeApprovalDraft;
  readonly requestId: RoutineId;
  readonly token: Redacted.Redacted;
  readonly targetFile: string;
  readonly command: Option.Option<DirectCommand>;
};

export const finishWakeApproval = Effect.fn('finishWakeApproval')(function* (
  request: VerifyWakeGrant,
): Effect.fn.Return<CommandResult<'session wake-authorize'>, ClientFailure | CredentialsFailed> {
  const grant = yield* verifyWakeGrant(request);
  const { targetFile, draft } = request;
  const { workspaceId, sessionId, credential } = draft;
  const { commandDigest } = grant;

  yield* writeWakeTargetFile({ workspaceId, sessionId, targetFile, credential, commandDigest });
  yield* clearWakeApprovalDraft({ targetFile });

  const expiry = DateTime.formatIso(grant.expiresAt);
  const lines = [`Saved the approved wake target to ${targetFile}`, `Grant ${grant.grantId} expires ${expiry}`];

  if (Option.isSome(commandDigest)) {
    lines.push(`Pinned command ${commandDigest.value}`);
  }

  return { lines, result: { workspaceId, sessionId, targetFile, grant } };
});

const inspectWakeGrant = Effect.fn('inspectWakeGrant')(function* ({
  call,
  draft,
  requestId,
  targetFile: path,
}: VerifyWakeGrant): Effect.fn.Return<WakeGrant, CredentialsFailed> {
  const { credential, grantDays, renewGrantId, sessionId, workspaceId } = draft;
  const expectedGrantId = renewGrantId ?? requestId;
  const step = CredentialsStep.Decode;

  // A refused wake credential must never invalidate the owner's CLI login.
  const grant = yield* call({ name: 'inspectExoWake', input: { workspaceId, sessionId }, credential }).pipe(
    Effect.mapError(() => new CredentialsFailed({ step, path, reason: 'Could not verify the live wake grant' })),
  );

  const hasExpectedGrant = grant.grantId === expectedGrantId && grant.grantDays === grantDays;
  const now = DateTime.nowUnsafe();

  if (!hasExpectedGrant || !DateTime.isGreaterThan(grant.expiresAt, now)) {
    return yield* new CredentialsFailed({ step, path, reason: 'The live wake grant does not match the approval' });
  }

  return grant;
});

const verifyWakeGrant = Effect.fn('verifyWakeGrant')(function* (
  setup: VerifyWakeGrant,
): Effect.fn.Return<WakeGrant, ClientFailure | CredentialsFailed> {
  const { call, command, draft, token, targetFile: path } = setup;
  const { renewGrantId, sessionId, workspaceId } = draft;
  const step = CredentialsStep.Decode;
  const initial = yield* inspectWakeGrant(setup);

  if (Option.isNone(command)) {
    if (renewGrantId === undefined && Option.isSome(initial.commandDigest)) {
      return yield* new CredentialsFailed({ step, path, reason: 'The new wake grant has an unexpected command' });
    }

    return initial;
  }

  const { agentId, granteePrincipalId, variables, script, secrets } = command.value;
  const restrictedCommand = { sessionId, exoWakeGrantId: initial.grantId, script, secrets };
  const access = { variables, secrets: {}, restrictedCommand };
  const canonical = canonicalExecutionAccess(access);
  const digest = `sha256:${sha256Hex({ contents: canonical })}`;

  const install = Effect.fn('install')(function* (): Effect.fn.Return<WakeGrant, ClientFailure | CredentialsFailed> {
    if (Option.isSome(initial.commandDigest)) {
      return initial;
    }

    const replaceGrantId = Option.fromUndefinedOr(command.value.replaceGrantId);

    yield* call({
      name: 'installManagedWakeCommand',
      input: { workspaceId, agentId, granteePrincipalId, access, replaceGrantId },
      credential: token,
    });

    return yield* inspectWakeGrant(setup);
  });

  const installed = yield* install();

  if (!Option.contains(installed.commandDigest, digest)) {
    return yield* new CredentialsFailed({ step, path, reason: 'The host did not confirm the reviewed wake command' });
  }

  return installed;
});
