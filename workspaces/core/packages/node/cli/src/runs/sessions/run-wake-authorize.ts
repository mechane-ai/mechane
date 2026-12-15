import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import { EXO_WAKE_SHORT_GRANT_DAYS, TOKEN_RANDOM_BYTES, TokenPrefix } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { Effect, Option, Redacted } from 'effect';
import { randomBytes } from 'node:crypto';
import { checkUnusedPrivateFilePath } from '../../settings/check-unused-private-file-path.ts';
import { loadWakeApprovalDraft, saveWakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import type { WakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import { withWorkspace } from '../with-workspace.ts';
import { finishWakeApproval, readDirectWakeCommand } from './direct-wake-command.ts';
import { requestWakeApproval } from './wake-request.ts';

type WorkspaceWakeAccess = { readonly workspaceId: WorkspaceId; readonly token: Redacted.Redacted };
type WakeCommand = RunInput<'session wake-authorize'>;
type WakeResult = CommandResult<'session wake-authorize'>;
type PrepareWake = Pick<WakeCommand, 'call' | 'origin' | 'selectedWorkspaceId' | 'input'>;
type PreparedWake = {
  readonly selectedWorkspaceId: Option.Option<WorkspaceId>;
  readonly use: (access: WorkspaceWakeAccess) => Effect.Effect<WakeResult, RunFailure>;
};

export const runWakeAuthorize = Effect.fn('runWakeAuthorize')(function* ({
  credentials,
  ...request
}: WakeCommand): Effect.fn.Return<WakeResult, RunFailure> {
  const approval = yield* prepareWakeAuthorization(request);
  const apiKey = Option.none<Redacted.Redacted>();

  return yield* withWorkspace({
    call: request.call,
    origin: request.origin,
    credentials: { ...credentials, apiKey },
    ...approval,
  });
});

type WakeIntent = Omit<WakeApprovalDraft, 'workspaceId' | 'credential'>;
type PrepareDraft = {
  readonly intent: WakeIntent;
  readonly workspaceId: WorkspaceId;
  readonly targetFile: string;
  readonly stored: Option.Option<WakeApprovalDraft>;
};

const prepareDraft = Effect.fn('prepareDraft')(function* ({
  intent,
  workspaceId,
  targetFile,
  stored,
}: PrepareDraft): Effect.fn.Return<WakeApprovalDraft, CredentialsFailed> {
  if (Option.isSome(stored)) {
    return stored.value;
  }

  const random = randomBytes(TOKEN_RANDOM_BYTES);
  const secret = `${TokenPrefix.ExoWake}${random.toString('base64url')}`;
  const credential = Redacted.make(secret);
  const draft = { ...intent, workspaceId, credential };

  yield* saveWakeApprovalDraft({ targetFile, draft });

  return draft;
});

type ResumeWake = Pick<PrepareDraft, 'intent' | 'targetFile' | 'stored'> & Pick<PrepareWake, 'selectedWorkspaceId'>;

const resumeWorkspace = Effect.fn('resumeWorkspace')(function* ({
  intent,
  targetFile,
  stored,
  selectedWorkspaceId,
}: ResumeWake): Effect.fn.Return<Option.Option<WorkspaceId>, CredentialsFailed> {
  if (Option.isNone(stored)) {
    return selectedWorkspaceId;
  }

  const prior = stored.value;
  const intendedWorkspace = Option.orElse(selectedWorkspaceId, () => Option.some(prior.workspaceId));
  const hasMatchingSession = prior.origin === intent.origin && prior.sessionId === intent.sessionId;
  const hasMatchingWorkspace = Option.contains(intendedWorkspace, prior.workspaceId);
  const hasMatchingGrant = prior.grantDays === intent.grantDays && prior.renewGrantId === intent.renewGrantId;
  const hasMatchingTarget = hasMatchingSession && hasMatchingWorkspace;

  if (!hasMatchingTarget || !hasMatchingGrant || prior.commandHash !== intent.commandHash) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Read,
      path: targetFile,
      reason: 'Resume the pending wake with its original origin, workspace, session, grant, duration and command file',
    });
  }

  return intendedWorkspace;
});

export const prepareWakeAuthorization = Effect.fn('prepareWakeAuthorization')(function* ({
  call,
  origin,
  selectedWorkspaceId,
  input,
}: PrepareWake): Effect.fn.Return<PreparedWake, CredentialsFailed> {
  const { sessionId, renewGrantId } = input;
  const renewal = Option.fromNullishOr(renewGrantId).pipe(
    Option.map((id) => ({ renewGrantId: id })),
    Option.getOrElse(() => ({})),
  );
  const targetFile = yield* checkUnusedPrivateFilePath({ targetFile: input.targetFile });
  const reviewed = yield* readDirectWakeCommand(input);
  const command = Option.map(reviewed, (review) => review.command);
  const binding = Option.match(reviewed, { onNone: () => ({}), onSome: ({ commandHash }) => ({ commandHash }) });
  const stored = yield* loadWakeApprovalDraft({ targetFile });
  const requestedDays = Option.fromUndefinedOr(input.grantDays);
  const defaultDays = Option.map(stored, (draft) => draft.grantDays);
  const selectedDays = Option.orElse(requestedDays, () => defaultDays);
  const grantDays = Option.getOrElse(selectedDays, (): ExoWakeGrantDays => EXO_WAKE_SHORT_GRANT_DAYS);
  const intent = { ...renewal, ...binding, sessionId, grantDays, origin: origin.origin };
  const draftInput = { intent, targetFile, stored };
  const workspace = yield* resumeWorkspace({ ...draftInput, selectedWorkspaceId });

  const use = Effect.fn('authorizeSessionWake')(function* ({
    workspaceId,
    token,
  }: WorkspaceWakeAccess): Effect.fn.Return<WakeResult, RunFailure> {
    const draft = yield* prepareDraft({ ...draftInput, workspaceId });
    const setup = { call, draft, token, targetFile, command };
    const requestId = yield* requestWakeApproval({ ...setup, origin });

    return yield* finishWakeApproval({ ...setup, requestId });
  });

  return { selectedWorkspaceId: workspace, use };
});
