import { WakeApprovalDenied, WakeApprovalExpired, WakeGrantDurationMismatched } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import { EXO_WAKE_SHORT_GRANT_DAYS, ExoWakeRequestStatus, TOKEN_RANDOM_BYTES, TokenPrefix } from '@mechane/protocol';
import type { catalog, ExoWakeGrantDays, OperationInput, OperationOutput } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { DateTime, Duration, Effect, Option, Redacted, Schedule } from 'effect';
import { createHash, randomBytes } from 'node:crypto';
import { checkUnusedPrivateFilePath } from '../../settings/check-unused-private-file-path.ts';
import { withWorkspace } from '../with-workspace.ts';
import { sessionConsolePage } from './session-console-page.ts';
import { isWakeApprovalRetryable } from './wake-approval-retry.ts';
import { writeWakeTargetFile } from './wake-target-file.ts';

const APPROVAL_WAIT_LIMIT = Duration.minutes(10);
const POLL_INTERVAL = Duration.seconds(2);
const REQUEST_RETRY_COUNT = 2;

type ExoWakePoll = OperationOutput<typeof catalog.getExoWakeRequest>;

type WakeApprovalFailure = ClientFailure | WakeApprovalDenied | WakeApprovalExpired | WakeGrantDurationMismatched;

type WaitApproval = {
  readonly grantDays: ExoWakeGrantDays;
  readonly call: OperationCall<'getExoWakeRequest'>;
  readonly request: CallRequest<'getExoWakeRequest'>;
};

const waitForWakeApproval = Effect.fn('waitForWakeApproval')(function* ({
  call,
  request,
  grantDays,
}: WaitApproval): Effect.fn.Return<void, WakeApprovalFailure> {
  const schedule = Schedule.spaced(POLL_INTERVAL);

  const pollWakeApproval = Effect.fn('pollWakeApproval')(function* (): Effect.fn.Return<ExoWakePoll, ClientFailure> {
    yield* Effect.sleep(POLL_INTERVAL);

    return yield* call(request).pipe(
      Effect.retry({ schedule, while: (failure) => isWakeApprovalRetryable({ failure }) }),
    );
  });

  for (let current = yield* pollWakeApproval(); ; current = yield* pollWakeApproval()) {
    if (current.grantDays !== grantDays) {
      return yield* new WakeGrantDurationMismatched({ requestedDays: grantDays, reportedDays: current.grantDays });
    }

    if (current.status === ExoWakeRequestStatus.Approved) {
      return;
    }

    if (current.status === ExoWakeRequestStatus.Denied) {
      return yield* new WakeApprovalDenied({});
    }

    if (current.status === ExoWakeRequestStatus.Expired) {
      return yield* new WakeApprovalExpired({});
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
  const { sessionId, grantDays = EXO_WAKE_SHORT_GRANT_DAYS } = input;

  const targetFile = yield* checkUnusedPrivateFilePath({ targetFile: input.targetFile });

  const random = randomBytes(TOKEN_RANDOM_BYTES);
  const secret = `${TokenPrefix.ExoWake}${random.toString('base64url')}`;
  const credential = Redacted.make(secret);
  const tokenHash = createHash('sha256').update(secret).digest('hex');

  const authorizeSessionWake = Effect.fn('authorizeSessionWake')(function* ({
    workspaceId,
    token,
  }: WorkspaceWakeAccess): Effect.fn.Return<WorkspaceId, WakeApprovalFailure> {
    const requestRetry = Schedule.spaced(POLL_INTERVAL);
    const request = { workspaceId, sessionId, tokenHash, ...wakeGrantRequestTerm({ grantDays }) };

    const {
      agentId,
      requestId,
      expiresAt,
      grantDays: reportedDays,
    } = yield* call({ name: 'requestExoWake', input: request, credential: token }).pipe(
      Effect.retry({
        schedule: requestRetry,
        times: REQUEST_RETRY_COUNT,
        while: (failure) => isWakeApprovalRetryable({ failure }),
      }),
    );

    if (reportedDays !== grantDays) {
      return yield* new WakeGrantDurationMismatched({ requestedDays: grantDays, reportedDays });
    }

    const page = sessionConsolePage({ origin, workspaceId, agentId, sessionId });

    page.searchParams.set('wakeRequest', requestId);

    const now = DateTime.nowUnsafe();
    const remainingMs = DateTime.toEpochMillis(expiresAt) - DateTime.toEpochMillis(now);

    if (remainingMs <= 0) {
      return yield* new WakeApprovalExpired({});
    }

    writeDiagnostic({
      program: PROGRAM,
      line: `Review this ${grantDays}-day wake request on a paired host: mechane session wake-review ${sessionId} ${requestId} --output json`,
    });
    writeDiagnostic({ program: PROGRAM, line: `Open ${page.href} to review in the Console instead` });

    const maxWaitMs = Duration.toMillis(APPROVAL_WAIT_LIMIT);
    const waitMs = Math.min(remainingMs, maxWaitMs);
    const duration = Duration.millis(waitMs);
    const expired = new WakeApprovalExpired({});

    yield* waitForWakeApproval({
      call,
      grantDays,
      request: { name: 'getExoWakeRequest', input: { workspaceId, sessionId, requestId }, credential: token },
    }).pipe(Effect.timeoutOrElse({ duration, orElse: () => Effect.fail(expired) }));

    return workspaceId;
  });

  const apiKey = Option.none<Redacted.Redacted>();

  const workspaceId = yield* withWorkspace({
    call,
    origin,
    credentials: { ...credentials, apiKey },
    selectedWorkspaceId,
    use: authorizeSessionWake,
  });

  yield* writeWakeTargetFile({ workspaceId, sessionId, targetFile, credential });

  return { lines: [`Saved the approved wake target to ${targetFile}`], result: { workspaceId, sessionId, targetFile } };
});
