import { WakeApprovalExpired } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import { ErrorFamily, ExoWakeRequestStatus, TOKEN_RANDOM_BYTES, TokenPrefix } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import type { ManagedAgentId, ManagedSessionId, RoutineId, WorkspaceId } from '@mechane/records';
import { DateTime, Duration, Effect, Match, Option, Redacted, Schedule } from 'effect';
import { createHash, randomBytes } from 'node:crypto';
import { withWorkspace } from '../with-workspace.ts';
import { checkWakeTargetPath, writeWakeTargetFile } from './wake-target-file.ts';

const APPROVAL_WAIT_LIMIT = Duration.minutes(10);
const POLL_INTERVAL = Duration.seconds(2);
const REQUEST_RETRY_COUNT = 2;

type ApprovalPage = {
  readonly origin: URL;
  readonly workspaceId: WorkspaceId;
  readonly agentId: ManagedAgentId;
  readonly sessionId: ManagedSessionId;
  readonly requestId: RoutineId;
};

function wakeApprovalPage({ origin, workspaceId, agentId, sessionId, requestId }: ApprovalPage): URL {
  const path = [
    '',
    'console',
    'workspaces',
    encodeURIComponent(workspaceId),
    'agents',
    encodeURIComponent(agentId),
    'sessions',
    encodeURIComponent(sessionId),
  ].join('/');

  const page = new URL(path, origin);

  page.searchParams.set('wakeRequest', requestId);

  return page;
}

const TRANSIENT_ERROR_FAMILIES: ReadonlySet<ErrorFamily> = new Set([ErrorFamily.Unavailable, ErrorFamily.RateLimited]);

type RetryableFailures = {
  readonly [T in ClientFailure['_tag']]: (failure: Extract<ClientFailure, Readonly<Record<'_tag', T>>>) => boolean;
};

const RETRYABLE_FAILURES: Readonly<RetryableFailures> = {
  OriginUnreachable: () => true,
  RequestTimedOut: () => true,
  OperationFailed: ({ family }) => TRANSIENT_ERROR_FAMILIES.has(family),
  ResponseUnreadable: () => false,
};

type ExoWakePoll = OperationOutput<typeof catalog.getExoWakeRequest>;

type WaitApproval = {
  readonly call: OperationCall<'getExoWakeRequest'>;
  readonly request: CallRequest<'getExoWakeRequest'>;
};

const waitForWakeApproval = Effect.fn('waitForWakeApproval')(function* ({
  call,
  request,
}: WaitApproval): Effect.fn.Return<void, ClientFailure | WakeApprovalExpired> {
  const schedule = Schedule.spaced(POLL_INTERVAL);

  const pollWakeApproval = Effect.fn('pollWakeApproval')(function* (): Effect.fn.Return<ExoWakePoll, ClientFailure> {
    yield* Effect.sleep(POLL_INTERVAL);

    return yield* call(request).pipe(
      Effect.retry({ schedule, while: (failure) => Match.valueTags(failure, RETRYABLE_FAILURES) }),
    );
  });

  for (
    let current = yield* pollWakeApproval();
    current.status !== ExoWakeRequestStatus.Approved;
    current = yield* pollWakeApproval()
  ) {
    if (current.status === ExoWakeRequestStatus.Expired) {
      return yield* new WakeApprovalExpired({});
    }
  }
});

type WorkspaceWakeAccess = { readonly workspaceId: WorkspaceId; readonly token: Redacted.Redacted };

export const runWakeAuthorize = Effect.fn('runWakeAuthorize')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'session wake-authorize'>): Effect.fn.Return<CommandResult<'session wake-authorize'>, RunFailure> {
  const { sessionId } = input;

  const targetFile = yield* checkWakeTargetPath({ targetFile: input.targetFile });

  const random = randomBytes(TOKEN_RANDOM_BYTES);
  const secret = `${TokenPrefix.ExoWake}${random.toString('base64url')}`;
  const credential = Redacted.make(secret);
  const tokenHash = createHash('sha256').update(secret).digest('hex');

  const authorizeSessionWake = Effect.fn('authorizeSessionWake')(function* ({
    workspaceId,
    token,
  }: WorkspaceWakeAccess): Effect.fn.Return<WorkspaceId, ClientFailure | WakeApprovalExpired> {
    const requestRetry = Schedule.spaced(POLL_INTERVAL);

    const { agentId, requestId, expiresAt } = yield* call({
      name: 'requestExoWake',
      input: { workspaceId, sessionId, tokenHash },
      credential: token,
    }).pipe(
      Effect.retry({
        schedule: requestRetry,
        times: REQUEST_RETRY_COUNT,
        while: (failure) => Match.valueTags(failure, RETRYABLE_FAILURES),
      }),
    );

    const page = wakeApprovalPage({ origin, workspaceId, agentId, sessionId, requestId });
    const now = DateTime.nowUnsafe();
    const remainingMs = DateTime.toEpochMillis(expiresAt) - DateTime.toEpochMillis(now);

    if (remainingMs <= 0) {
      return yield* new WakeApprovalExpired({});
    }

    writeDiagnostic({ program: PROGRAM, line: `Open ${page.href} and approve the exo wake request` });
    writeDiagnostic({ program: PROGRAM, line: 'Waiting for browser approval' });

    const maxWaitMs = Duration.toMillis(APPROVAL_WAIT_LIMIT);
    const waitMs = Math.min(remainingMs, maxWaitMs);
    const duration = Duration.millis(waitMs);
    const expired = new WakeApprovalExpired({});

    yield* waitForWakeApproval({
      call,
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
