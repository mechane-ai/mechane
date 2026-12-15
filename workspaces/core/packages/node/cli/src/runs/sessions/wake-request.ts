import {
  CredentialsFailed,
  CredentialsStep,
  WakeApprovalDenied,
  WakeApprovalExpired,
  WakeGrantDurationMismatched,
} from '@mechane/cli-kernel';
import type { RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { sha256Hex, writeDiagnostic } from '@mechane/program';
import { EXO_WAKE_SHORT_GRANT_DAYS, ExoWakeRequestStatus } from '@mechane/protocol';
import type { catalog, ExoWakeGrantDays, OperationInput, OperationOutput } from '@mechane/protocol';
import type { ManagedAgentId, RoutineId } from '@mechane/records';
import { DateTime, Duration, Effect, Option, Redacted, Schedule } from 'effect';
import { clearWakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import type { WakeApprovalDraft } from '../../settings/wake-approval-draft.ts';
import type { DirectCommand } from './direct-wake-command.ts';
import { sessionConsolePage } from './session-console-page.ts';
import { FIRST_WAKE_APPROVAL_POLL, isWakeApprovalRetryable, nextWakeApprovalPoll } from './wake-approval-retry.ts';

const REQUEST_RETRY_COUNT = 2;

type ExoWakePoll = OperationOutput<typeof catalog.getExoWakeRequest>;

type WakeApprovalFailure = ClientFailure | WakeApprovalDenied | WakeApprovalExpired | WakeGrantDurationMismatched;

type WaitApproval = {
  readonly agentId: ManagedAgentId;
  readonly grantDays: ExoWakeGrantDays;
  readonly renewGrantId?: RoutineId;
  readonly call: OperationCall<'getExoWakeRequest'>;
  readonly request: CallRequest<'getExoWakeRequest'>;
  readonly targetFile: string;
};

type CheckApproval = Pick<WaitApproval, 'agentId' | 'grantDays' | 'renewGrantId' | 'targetFile'> & {
  readonly requestId: RoutineId;
  readonly current: ExoWakePoll;
};

const isApprovalPending = Effect.fn('isApprovalPending')(function* ({
  current,
  requestId,
  agentId,
  grantDays,
  renewGrantId,
  targetFile,
}: CheckApproval): Effect.fn.Return<boolean, WakeApprovalFailure | CredentialsFailed> {
  if (current.renewGrantId !== renewGrantId || current.requestId !== requestId || current.agentId !== agentId) {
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
  agentId,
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
    const isPending = yield* isApprovalPending({
      current,
      requestId: request.input.requestId,
      agentId,
      grantDays,
      ...renewal,
      targetFile,
    });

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

type WakeRequest = {
  readonly draft: WakeApprovalDraft;
  readonly targetFile: string;
  readonly origin: URL;
  readonly token: Redacted.Redacted;
  readonly call: RunInput<'session wake-authorize'>['call'];
  readonly command: Option.Option<DirectCommand>;
};
type IssuedRequest = OperationOutput<typeof catalog.requestExoWake>;
type PendingRequest = WakeRequest & { readonly issued: IssuedRequest };

const issue = Effect.fn('issue')(function* ({
  call,
  draft,
  token,
  targetFile,
  command,
}: WakeRequest): Effect.fn.Return<IssuedRequest, WakeApprovalFailure | CredentialsFailed> {
  const { workspaceId, sessionId, grantDays, renewGrantId } = draft;
  const renewal = Option.fromNullishOr(renewGrantId).pipe(
    Option.map((id) => ({ renewGrantId: id })),
    Option.getOrElse(() => ({})),
  );
  const secret = Redacted.value(draft.credential);
  const tokenHash = sha256Hex({ contents: secret });
  const requestRetry = Schedule.spaced(FIRST_WAKE_APPROVAL_POLL);
  const request = { ...renewal, workspaceId, sessionId, tokenHash, ...wakeGrantRequestTerm({ grantDays }) };

  const issued = yield* call({ name: 'requestExoWake', input: request, credential: token }).pipe(
    Effect.retry({
      schedule: requestRetry,
      times: REQUEST_RETRY_COUNT,
      while: (failure) => isWakeApprovalRetryable({ failure }),
    }),
  );

  if (Option.isSome(command) && command.value.agentId !== issued.agentId) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path: targetFile,
      reason: 'The reviewed agent does not own this session. Do not approve this wake request',
    });
  }

  if (issued.renewGrantId !== renewGrantId) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path: targetFile,
      reason: 'The host did not confirm the requested grant. Do not approve this wake request',
    });
  }

  if (issued.grantDays !== grantDays) {
    return yield* new WakeGrantDurationMismatched({ requestedDays: grantDays, reportedDays: issued.grantDays });
  }

  return issued;
});

function showApproval({ origin, command, draft, issued }: PendingRequest): void {
  const { workspaceId, sessionId, renewGrantId, grantDays } = draft;
  const { agentId, requestId, expiresAt } = issued;
  const page = sessionConsolePage({ origin, workspaceId, agentId, sessionId });

  page.searchParams.set('wakeRequest', requestId);

  if (renewGrantId !== undefined) {
    writeDiagnostic({
      program: PROGRAM,
      line: `Renewing grant ${renewGrantId}. Approval invalidates its current credential.`,
    });
  }

  if (Option.isSome(command)) {
    writeDiagnostic({
      program: PROGRAM,
      line: `After wake approval, this CLI will install the reviewed command for ${agentId} and ${command.value.granteePrincipalId}.`,
    });

    if (command.value.replaceGrantId !== undefined) {
      writeDiagnostic({ program: PROGRAM, line: `Installation revokes grant ${command.value.replaceGrantId}.` });
    }
  }

  writeDiagnostic({
    program: PROGRAM,
    line: `Review this ${grantDays}-day wake request on a paired host: mechane session wake-review ${sessionId} ${requestId} --output json`,
  });
  writeDiagnostic({ program: PROGRAM, line: `Open ${page.href} to review in the Console instead` });

  const deadlineText = DateTime.formatIso(expiresAt);

  writeDiagnostic({ program: PROGRAM, line: `Approve before ${deadlineText}` });
}

export const requestWakeApproval = Effect.fn('requestWakeApproval')(function* (
  setup: WakeRequest,
): Effect.fn.Return<RoutineId, WakeApprovalFailure | CredentialsFailed> {
  const issued = yield* issue(setup);
  const { call, draft, token, targetFile } = setup;
  const { sessionId, workspaceId } = draft;
  const { agentId, requestId, expiresAt, ...renewal } = issued;
  const poll: CallRequest<'getExoWakeRequest'> = {
    name: 'getExoWakeRequest',
    input: { workspaceId, sessionId, requestId },
    credential: token,
  };

  const current = yield* call(poll);
  const expected = { agentId, ...renewal, targetFile };
  const isPending = yield* isApprovalPending({ current, requestId, ...expected });

  if (!isPending) {
    return requestId;
  }

  const now = DateTime.nowUnsafe();
  const wait = DateTime.distance(now, expiresAt);

  if (!Duration.isPositive(wait)) {
    return yield* new WakeApprovalExpired({});
  }

  showApproval({ ...setup, issued });

  const expired = new WakeApprovalExpired({});

  yield* waitForWakeApproval({ call, ...expected, request: poll }).pipe(
    Effect.timeoutOrElse({ duration: wait, orElse: () => Effect.fail(expired) }),
  );

  return requestId;
});
