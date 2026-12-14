import {
  CredentialsFailed,
  CredentialsStep,
  WakeApprovalDenied,
  WakeApprovalExpired,
  WakeGrantDurationMismatched,
} from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import { EXO_WAKE_SHORT_GRANT_DAYS, ExoWakeRequestStatus, TOKEN_RANDOM_BYTES, TokenPrefix } from '@mechane/protocol';
import type { catalog, ExoWakeGrantDays, OperationInput, OperationOutput } from '@mechane/protocol';
import type { RoutineId, WorkspaceId } from '@mechane/records';
import { DateTime, Duration, Effect, Option, Redacted, Schedule } from 'effect';
import { createHash, randomBytes } from 'node:crypto';
import { checkUnusedPrivateFilePath } from '../../settings/check-unused-private-file-path.ts';
import {
  clearWakeApprovalDraft,
  loadWakeApprovalDraft,
  saveWakeApprovalDraft,
} from '../../settings/wake-approval-draft.ts';
import type { WakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import { withWorkspace } from '../with-workspace.ts';
import { sessionConsolePage } from './session-console-page.ts';
import { FIRST_WAKE_APPROVAL_POLL, isWakeApprovalRetryable, nextWakeApprovalPoll } from './wake-approval-retry.ts';
import { writeWakeTargetFile } from './wake-target-file.ts';

const REQUEST_RETRY_COUNT = 2;

type ExoWakePoll = OperationOutput<typeof catalog.getExoWakeRequest>;

type WakeApprovalFailure = ClientFailure | WakeApprovalDenied | WakeApprovalExpired | WakeGrantDurationMismatched;

type WaitApproval = {
  readonly grantDays: ExoWakeGrantDays;
  readonly renewGrantId?: RoutineId;
  readonly call: OperationCall<'getExoWakeRequest'>;
  readonly request: CallRequest<'getExoWakeRequest'>;
  readonly targetFile: string;
};

type CheckApproval = Pick<WaitApproval, 'grantDays' | 'renewGrantId' | 'targetFile'> & {
  readonly current: ExoWakePoll;
};

const isApprovalPending = Effect.fn('isApprovalPending')(function* ({
  current,
  grantDays,
  renewGrantId,
  targetFile,
}: CheckApproval): Effect.fn.Return<boolean, WakeApprovalFailure | CredentialsFailed> {
  if (current.renewGrantId !== renewGrantId) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path: targetFile,
      reason: 'The approval does not match the requested wake grant',
    });
  }

  if (current.grantDays !== grantDays) {
    return yield* new WakeGrantDurationMismatched({ requestedDays: grantDays, reportedDays: current.grantDays });
  }

  switch (current.status) {
    case ExoWakeRequestStatus.Approved:
      return false;
    case ExoWakeRequestStatus.Pending:
      return true;
    case ExoWakeRequestStatus.Denied:
      yield* clearWakeApprovalDraft({ targetFile });

      return yield* new WakeApprovalDenied({});
    case ExoWakeRequestStatus.Expired:
      yield* clearWakeApprovalDraft({ targetFile });

      return yield* new WakeApprovalExpired({});
  }
});

const waitForWakeApproval = Effect.fn('waitForWakeApproval')(function* ({
  call,
  request,
  grantDays,
  targetFile,
  ...renewal
}: WaitApproval): Effect.fn.Return<void, WakeApprovalFailure | CredentialsFailed> {
  const schedule = Schedule.spaced(FIRST_WAKE_APPROVAL_POLL);

  const poll = call(request).pipe(Effect.retry({ schedule, while: (failure) => isWakeApprovalRetryable({ failure }) }));

  for (let interval = FIRST_WAKE_APPROVAL_POLL; ; interval = nextWakeApprovalPoll({ interval })) {
    yield* Effect.sleep(interval);

    const current = yield* poll;
    const isPending = yield* isApprovalPending({ current, grantDays, ...renewal, targetFile });

    if (!isPending) {
      return;
    }
  }
});

type WakeGrantTerm = { readonly grantDays: ExoWakeGrantDays };
type OptionalWakeGrantTerm = Pick<OperationInput<typeof catalog.requestExoWake>, 'grantDays'>;

function wakeGrantRequestTerm({ grantDays }: WakeGrantTerm): OptionalWakeGrantTerm {
  if (grantDays === EXO_WAKE_SHORT_GRANT_DAYS) {
    return {};
  }

  return { grantDays };
}

type WorkspaceWakeAccess = { readonly workspaceId: WorkspaceId; readonly token: Redacted.Redacted };

export const runWakeAuthorize = Effect.fn('runWakeAuthorize')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'session wake-authorize'>): Effect.fn.Return<CommandResult<'session wake-authorize'>, RunFailure> {
  const { sessionId, renewGrantId } = input;
  const renewal = Option.fromNullishOr(renewGrantId).pipe(
    Option.map((id) => ({ renewGrantId: id })),
    Option.getOrElse(() => ({})),
  );
  const targetFile = yield* checkUnusedPrivateFilePath({ targetFile: input.targetFile });
  const stored = yield* loadWakeApprovalDraft({ targetFile });
  const requestedDays = Option.fromNullishOr(input.grantDays);

  const intendedWorkspace = Option.orElse(selectedWorkspaceId, () => {
    if (Option.isSome(stored)) {
      return Option.some(stored.value.workspaceId);
    }

    return Option.none();
  });

  const defaultDays = Option.map(stored, (draft) => draft.grantDays);
  const selectedDays = Option.orElse(requestedDays, () => defaultDays);
  const grantDays = Option.getOrElse(selectedDays, (): ExoWakeGrantDays => EXO_WAKE_SHORT_GRANT_DAYS);

  if (Option.isSome(stored)) {
    const {
      origin: storedOrigin,
      sessionId: storedSession,
      workspaceId: storedWorkspace,
      grantDays: storedDays,
    } = stored.value;

    const hasMatchingSession = storedOrigin === origin.origin && storedSession === sessionId;
    const hasMatchingWorkspace = Option.contains(intendedWorkspace, storedWorkspace);

    const hasMatchingGrant = storedDays === grantDays && stored.value.renewGrantId === renewGrantId;

    if (!hasMatchingSession || !hasMatchingWorkspace || !hasMatchingGrant) {
      return yield* new CredentialsFailed({
        step: CredentialsStep.Read,
        path: targetFile,
        reason: 'Resume the pending wake with its original origin, workspace, session, grant and duration',
      });
    }
  }

  const authorizeSessionWake = Effect.fn('authorizeSessionWake')(function* ({
    workspaceId,
    token,
  }: WorkspaceWakeAccess): Effect.fn.Return<WakeApprovalDraft, WakeApprovalFailure | CredentialsFailed> {
    const prepareDraft = Effect.fn('prepareDraft')(function* (): Effect.fn.Return<
      WakeApprovalDraft,
      CredentialsFailed
    > {
      if (Option.isSome(stored)) {
        return stored.value;
      }

      const random = randomBytes(TOKEN_RANDOM_BYTES);
      const secret = `${TokenPrefix.ExoWake}${random.toString('base64url')}`;
      const credential = Redacted.make(secret);
      const draft = { ...renewal, workspaceId, sessionId, grantDays, origin: origin.origin, credential };

      yield* saveWakeApprovalDraft({ targetFile, draft });

      return draft;
    });

    const draft = yield* prepareDraft();
    const secret = Redacted.value(draft.credential);
    const tokenHash = createHash('sha256').update(secret).digest('hex');
    const requestRetry = Schedule.spaced(FIRST_WAKE_APPROVAL_POLL);
    const request = { ...renewal, workspaceId, sessionId, tokenHash, ...wakeGrantRequestTerm({ grantDays }) };

    const {
      agentId,
      requestId,
      expiresAt,
      grantDays: reportedDays,
      renewGrantId: reportedGrant,
    } = yield* call({ name: 'requestExoWake', input: request, credential: token }).pipe(
      Effect.retry({
        schedule: requestRetry,
        times: REQUEST_RETRY_COUNT,
        while: (failure) => isWakeApprovalRetryable({ failure }),
      }),
    );

    if (reportedGrant !== renewGrantId) {
      return yield* new CredentialsFailed({
        step: CredentialsStep.Decode,
        path: targetFile,
        reason: 'The host did not confirm the requested grant. Do not approve this wake request',
      });
    }

    if (reportedDays !== grantDays) {
      return yield* new WakeGrantDurationMismatched({ requestedDays: grantDays, reportedDays });
    }

    const poll: CallRequest<'getExoWakeRequest'> = {
      name: 'getExoWakeRequest',
      input: { workspaceId, sessionId, requestId },
      credential: token,
    };

    const current = yield* call(poll);
    const isPending = yield* isApprovalPending({ current, grantDays, ...renewal, targetFile });

    if (!isPending) {
      return draft;
    }

    const page = sessionConsolePage({ origin, workspaceId, agentId, sessionId });

    page.searchParams.set('wakeRequest', requestId);

    const now = DateTime.nowUnsafe();
    const wait = DateTime.distance(now, expiresAt);

    if (!Duration.isPositive(wait)) {
      return yield* new WakeApprovalExpired({});
    }

    if (renewGrantId !== undefined) {
      writeDiagnostic({
        program: PROGRAM,
        line: `Renewing grant ${renewGrantId}. Approval invalidates its current credential.`,
      });
    }

    writeDiagnostic({
      program: PROGRAM,
      line: `Review this ${grantDays}-day wake request on a paired host: mechane session wake-review ${sessionId} ${requestId} --output json`,
    });
    writeDiagnostic({ program: PROGRAM, line: `Open ${page.href} to review in the Console instead` });

    const deadlineText = DateTime.formatIso(expiresAt);

    writeDiagnostic({ program: PROGRAM, line: `Approve before ${deadlineText}` });

    const expired = new WakeApprovalExpired({});

    yield* waitForWakeApproval({ call, grantDays, ...renewal, request: poll, targetFile }).pipe(
      Effect.timeoutOrElse({ duration: wait, orElse: () => Effect.fail(expired) }),
    );

    return draft;
  });

  const apiKey = Option.none<Redacted.Redacted>();

  const draft = yield* withWorkspace({
    call,
    origin,
    credentials: { ...credentials, apiKey },
    selectedWorkspaceId: intendedWorkspace,
    use: authorizeSessionWake,
  });

  const { workspaceId, credential } = draft;

  yield* writeWakeTargetFile({ workspaceId, sessionId, targetFile, credential });
  yield* clearWakeApprovalDraft({ targetFile });

  return { lines: [`Saved the approved wake target to ${targetFile}`], result: { workspaceId, sessionId, targetFile } };
});
