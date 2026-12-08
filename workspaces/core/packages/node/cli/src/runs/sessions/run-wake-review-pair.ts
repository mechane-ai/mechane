import { ApprovalTimedOut, CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import { ReviewClientPairStatus } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { DateTime, Duration, Effect, Option, Redacted, Schedule } from 'effect';
import { prepareReviewProfile, saveReviewProfile } from '../../settings/wake-review-profile.ts';
import { withWorkspace } from '../with-workspace.ts';
import { sessionConsolePage } from './session-console-page.ts';
import { isWakeApprovalRetryable } from './wake-approval-retry.ts';

const POLL_INTERVAL = Duration.seconds(2);
const PAIR_WAIT_LIMIT = Duration.minutes(10);

type PairApproval = OperationOutput<typeof catalog.pollReviewClientPair>;

type WaitInput = {
  readonly call: OperationCall<'pollReviewClientPair'>;
  readonly request: CallRequest<'pollReviewClientPair'>;
  readonly failure: ApprovalTimedOut;
};

const waitForPair = Effect.fn('waitForPair')(function* ({
  call,
  request,
  failure,
}: WaitInput): Effect.fn.Return<PairApproval, ClientFailure | ApprovalTimedOut> {
  const schedule = Schedule.spaced(POLL_INTERVAL);

  const poll = call(request).pipe(
    Effect.retry({ schedule, while: (failed) => isWakeApprovalRetryable({ failure: failed }) }),
  );

  const polling = Effect.fn('polling')(function* (): Effect.fn.Return<PairApproval, ClientFailure> {
    for (let pair = yield* poll; ; pair = yield* poll) {
      if (pair.status === ReviewClientPairStatus.Paired) {
        return pair;
      }

      yield* Effect.sleep(POLL_INTERVAL);
    }
  });

  const wait = polling();

  return yield* wait.pipe(Effect.timeoutOrElse({ duration: failure.timeout, orElse: () => Effect.fail(failure) }));
});

type StartedPair = {
  readonly workspaceId: WorkspaceId;
  readonly pair: OperationOutput<typeof catalog.startReviewClientPair>;
};

type OwnerAccess = { readonly workspaceId: WorkspaceId; readonly token: Redacted.Redacted };

export const runWakeReviewPair = Effect.fn('runWakeReviewPair')(function* ({
  call,
  origin,
  credentials,
  selectedWorkspaceId,
  input,
}: RunInput<'session wake-review-pair'>): Effect.fn.Return<CommandResult<'session wake-review-pair'>, RunFailure> {
  const { sessionId, reviewFile } = input;
  const { configurationRoot } = credentials;
  const selection = { configurationRoot, origin, sessionId, selectedWorkspaceId, reviewFile };
  const path = yield* prepareReviewProfile(selection);

  const start = Effect.fn('start')(function* ({
    workspaceId,
    token,
  }: OwnerAccess): Effect.fn.Return<StartedPair, ClientFailure> {
    const pair = yield* call({ name: 'startReviewClientPair', input: { workspaceId, sessionId }, credential: token });

    return { workspaceId, pair };
  });

  const apiKey = Option.none<Redacted.Redacted>();

  const { workspaceId, pair } = yield* withWorkspace({
    call,
    origin,
    credentials: { ...credentials, apiKey },
    selectedWorkspaceId,
    use: start,
  });

  const { pairId, agentId, userCode, deviceCode, expiresAt } = pair;
  const page = sessionConsolePage({ origin, workspaceId, agentId, sessionId });

  page.searchParams.set('wakeReviewPair', pairId);

  const now = DateTime.nowUnsafe();
  const remainingMs = DateTime.toEpochMillis(expiresAt) - DateTime.toEpochMillis(now);
  const maximumMs = Duration.toMillis(PAIR_WAIT_LIMIT);
  const waitMs = Math.min(remainingMs, maximumMs);
  const timeout = Duration.millis(waitMs);
  const failure = new ApprovalTimedOut({ userCode, timeout });

  if (remainingMs <= 0) {
    return yield* failure;
  }

  writeDiagnostic({
    program: PROGRAM,
    line: `Open ${page.href} and confirm that the wake review pairing code is ${userCode}`,
  });

  const request: CallRequest<'pollReviewClientPair'> = {
    name: 'pollReviewClientPair',
    input: { workspaceId, sessionId, pairId, deviceCode },
    credential: Option.none(),
  };

  const paired = yield* waitForPair({ call, request, failure });

  const credential = Option.fromNullishOr(paired.credential);
  const pairingExpiry = Option.fromNullishOr(paired.expiresAt);
  const expected = Redacted.value(deviceCode);
  const hasMatchingCredential = Option.exists(credential, (value) => Redacted.value(value) === expected);

  if (!hasMatchingCredential || Option.isNone(pairingExpiry)) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path,
      reason: 'The deployment returned a different or incomplete wake review pairing',
    });
  }

  const profile = { workspaceId, sessionId, origin: origin.origin, pairId, credential: deviceCode };

  yield* saveReviewProfile({ path, profile });

  return {
    lines: [`Paired wake reviews for ${sessionId}`, `Manage this pairing at ${page.href}`],
    result: {
      workspaceId,
      sessionId,
      pairId,
      origin: origin.origin,
      expiresAt: pairingExpiry.value,
      pairingUrl: page.href,
    },
  };
});
