import { ApprovalTimedOut, CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import type { CommandResult, RunFailure, RunInput } from '@mechane/cli-kernel';
import type { CallRequest, ClientFailure, OperationCall } from '@mechane/client';
import { PROGRAM } from '@mechane/commands';
import { writeDiagnostic } from '@mechane/program';
import { KeyUnrecognized, ReviewClientPairStatus } from '@mechane/protocol';
import type { catalog, OperationOutput } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { DateTime, Duration, Effect, Option, Redacted, Schedule, Schema } from 'effect';
import { prepareReviewProfile, saveReviewProfile } from '../../settings/wake-review-profile.ts';
import type { ReviewProfile } from '../../settings/wake-review-profile.ts';
import { withWorkspace } from '../with-workspace.ts';
import { sessionConsolePage } from './session-console-page.ts';
import { FIRST_WAKE_APPROVAL_POLL, isWakeApprovalRetryable, nextWakeApprovalPoll } from './wake-approval-retry.ts';

type PairApproval = OperationOutput<typeof catalog.pollReviewClientPair>;

type PairCall = OperationCall<'pollReviewClientPair'>;
type PairPoll = { readonly call: PairCall; readonly profile: ReviewProfile };
type WaitInput = PairPoll & { readonly failure: ApprovalTimedOut };

function pollInput({ profile }: Pick<PairPoll, 'profile'>): CallRequest<'pollReviewClientPair'> {
  const { workspaceId, sessionId, pairId, credential } = profile;

  return {
    name: 'pollReviewClientPair',
    input: { workspaceId, sessionId, pairId, deviceCode: credential },
    credential: Option.none(),
  };
}

const waitForPair = Effect.fn('waitForPair')(function* ({
  call,
  profile,
  failure,
}: WaitInput): Effect.fn.Return<PairApproval, ClientFailure | ApprovalTimedOut> {
  const schedule = Schedule.spaced(FIRST_WAKE_APPROVAL_POLL);

  const request = pollInput({ profile });

  const poll = call(request).pipe(
    Effect.retry({ schedule, while: (failed) => isWakeApprovalRetryable({ failure: failed }) }),
  );

  const polling = Effect.fn('polling')(function* (): Effect.fn.Return<PairApproval, ClientFailure> {
    for (let interval = FIRST_WAKE_APPROVAL_POLL; ; interval = nextWakeApprovalPoll({ interval })) {
      const pair = yield* poll;

      if (pair.status === ReviewClientPairStatus.Paired) {
        return pair;
      }

      yield* Effect.sleep(interval);
    }
  });

  const wait = polling();

  return yield* wait.pipe(Effect.timeoutOrElse({ duration: failure.timeout, orElse: () => Effect.fail(failure) }));
});

type PairCommandResult = CommandResult<'session wake-review-pair'>;
type FinishPair = PairPoll & { readonly origin: URL; readonly path: string };
type PairPage = Pick<FinishPair, 'origin' | 'profile'>;

function pairingPage({ origin, profile }: PairPage): URL {
  const { workspaceId, sessionId, pairId } = profile;
  const pending = Option.fromNullishOr(profile.pending);

  if (Option.isNone(pending)) {
    return new URL('/console', origin);
  }

  const page = sessionConsolePage({ origin, workspaceId, sessionId, agentId: pending.value.agentId });

  page.searchParams.set('wakeReviewPair', pairId);

  return page;
}

type PairedReceipt = Pick<FinishPair, 'profile' | 'path'> & { readonly page: URL; readonly paired: PairApproval };

const completedPair = Effect.fn('completedPair')(function* ({
  profile,
  path,
  page,
  paired,
}: PairedReceipt): Effect.fn.Return<PairCommandResult, CredentialsFailed> {
  const { workspaceId, sessionId, pairId, origin } = profile;
  const credential = Option.fromNullishOr(paired.credential);
  const pairingExpiry = Option.fromNullishOr(paired.expiresAt);
  const expected = Redacted.value(profile.credential);
  const hasMatchingCredential = Option.exists(credential, (value) => Redacted.value(value) === expected);

  if (!hasMatchingCredential || Option.isNone(pairingExpiry)) {
    return yield* new CredentialsFailed({
      step: CredentialsStep.Decode,
      path,
      reason: 'The deployment returned a different or incomplete wake review pairing',
    });
  }

  return {
    lines: [`Paired wake reviews for ${sessionId}`, `Manage this pairing at ${page.href}`],
    result: { workspaceId, sessionId, pairId, origin, expiresAt: pairingExpiry.value, pairingUrl: page.href },
  };
});

const finishPair = Effect.fn('finishPair')(function* ({
  call,
  origin,
  path,
  profile,
}: FinishPair): Effect.fn.Return<PairCommandResult, ClientFailure | ApprovalTimedOut | CredentialsFailed> {
  const page = pairingPage({ origin, profile });
  const pending = Option.fromNullishOr(profile.pending);

  if (Option.isNone(pending)) {
    const request = pollInput({ profile });
    const paired = yield* call(request);

    return yield* completedPair({ profile, path, page, paired });
  }

  const now = DateTime.nowUnsafe();
  const timeout = DateTime.distance(now, pending.value.expiresAt);
  const { userCode } = pending.value;
  const failure = new ApprovalTimedOut({ userCode, timeout });

  if (!Duration.isPositive(timeout)) {
    const request = pollInput({ profile });
    const paired = yield* call(request);

    return yield* completedPair({ profile, path, page, paired });
  }

  writeDiagnostic({
    program: PROGRAM,
    line: `Open ${page.href} and confirm that the wake review pairing code is ${userCode}`,
  });

  const deadlineText = DateTime.formatIso(pending.value.expiresAt);

  writeDiagnostic({ program: PROGRAM, line: `Approve before ${deadlineText}` });

  const paired = yield* waitForPair({ call, profile, failure });

  return yield* completedPair({ profile, path, page, paired });
});

const currentPair = Effect.fn('currentPair')(function* ({
  call,
  profile,
}: PairPoll): Effect.fn.Return<Option.Option<PairApproval>, ClientFailure> {
  const request = pollInput({ profile });
  const isUnrecognized = Schema.is(KeyUnrecognized);

  const missing = Option.none<PairApproval>();

  const attempted = Effect.fn('attempted')(function* (): Effect.fn.Return<Option.Option<PairApproval>, ClientFailure> {
    const response = yield* call(request);

    return Option.some(response);
  });

  return yield* attempted().pipe(
    Effect.catchTags({
      OperationFailed: (failure) => {
        if (isUnrecognized(failure.failure)) {
          return Effect.succeed(missing);
        }

        return Effect.fail(failure);
      },
    }),
  );
});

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
  const stored = yield* prepareReviewProfile(selection);
  const { path, previous } = stored;

  if (Option.isSome(previous)) {
    const profile = previous.value;
    const existing = yield* currentPair({ call, profile });

    if (Option.isSome(existing)) {
      if (existing.value.status === ReviewClientPairStatus.Paired) {
        const page = pairingPage({ origin, profile });

        return yield* completedPair({ profile, path, page, paired: existing.value });
      }

      return yield* finishPair({ call, origin, path, profile });
    }
  }

  const start = Effect.fn('start')(function* ({
    workspaceId,
    token,
  }: OwnerAccess): Effect.fn.Return<ReviewProfile, ClientFailure> {
    const pair = yield* call({ name: 'startReviewClientPair', input: { workspaceId, sessionId }, credential: token });
    const { pairId, agentId, userCode, deviceCode, expiresAt } = pair;
    const pending = { agentId, userCode, expiresAt };

    return { workspaceId, sessionId, pairId, origin: origin.origin, credential: deviceCode, pending };
  });

  const apiKey = Option.none<Redacted.Redacted>();

  const profile = yield* withWorkspace({
    call,
    origin,
    credentials: { ...credentials, apiKey },
    selectedWorkspaceId,
    use: start,
  });

  yield* saveReviewProfile({ ...stored, profile });

  return yield* finishPair({ call, origin, path, profile });
});
