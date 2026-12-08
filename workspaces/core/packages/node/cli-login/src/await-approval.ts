import type { ClientFailure, OperationCall } from '@mechane/client';
import { ErrorFamily, PollStatus } from '@mechane/protocol';
import type { ApprovedPoll, DeviceApprovalPoll } from '@mechane/protocol';
import { Duration, Effect, Match, Option, Schedule } from 'effect';
import type { Redacted } from 'effect';
import type { ApprovalOperation } from './types.ts';

/** A device approval's poll, and how long to wait before each poll. */
type AwaitApprovalInput = {
  readonly call: OperationCall<ApprovalOperation>;
  readonly pollToken: Redacted.Redacted;
  readonly interval: Duration.Duration;
};

type PollAfterIntervalInput = AwaitApprovalInput & { readonly delay: Duration.Duration };
const MAXIMUM_POLL_DELAY = Duration.seconds(30);
const POLL_DELAY_GROWTH = 2;

type PollDelay = { readonly delay: Duration.Duration; readonly maximum: Duration.Duration };

function nextDelay({ delay, maximum }: PollDelay): Duration.Duration {
  const longer = Duration.times(delay, POLL_DELAY_GROWTH);

  return Duration.min(longer, maximum);
}

/** The families of a poll's failure that the CLI polls again after: the deployment was unavailable or rate limited. */
const RETRIED_FAMILIES: ReadonlySet<ErrorFamily> = new Set([ErrorFamily.Unavailable, ErrorFamily.RateLimited]);

/** Whether a poll that failed so is polled again, under each tag of a call's failure. */
type RetriedFailures = {
  readonly [T in ClientFailure['_tag']]: (failure: Extract<ClientFailure, Readonly<Record<'_tag', T>>>) => boolean;
};

/** Whether a poll that failed so is polled again: one no server answered, or one a rate limit refused. */
const IS_RETRIED: Readonly<RetriedFailures> = {
  OriginUnreachable: () => true,
  RequestTimedOut: () => true,
  OperationFailed: ({ family }) => RETRIED_FAMILIES.has(family),
  ResponseUnreadable: () => false,
};

/**
 * Polls once each interval until the deployment answers that a browser approved, with the claimed key. A poll that no
 * server answered, or that a rate limit refused, is polled again, since the directory delivers a key at most once.
 */
export const awaitApproval = Effect.fn('awaitApproval')(function* ({
  call,
  pollToken,
  interval,
}: AwaitApprovalInput): Effect.fn.Return<ApprovedPoll, ClientFailure> {
  const maximum = Duration.max(interval, MAXIMUM_POLL_DELAY);

  for (let delay = interval; ; delay = nextDelay({ delay, maximum })) {
    const answer = yield* pollAfterInterval({ call, pollToken, interval, delay });

    if (answer.status === PollStatus.Approved) {
      return answer;
    }
  }
});

/** The approval's answer to a poll after one interval, polled again after each failure that `IS_RETRIED` names. */
const pollAfterInterval = Effect.fn('pollAfterInterval')(function* ({
  call,
  pollToken,
  interval,
  delay,
}: PollAfterIntervalInput): Effect.fn.Return<DeviceApprovalPoll, ClientFailure> {
  yield* Effect.sleep(delay);

  const credential = Option.none();
  const schedule = Schedule.spaced(interval);

  return yield* call({ name: 'pollDeviceApproval', input: { pollToken }, credential }).pipe(
    Effect.retry({ schedule, while: (failure) => Match.valueTags(failure, IS_RETRIED) }),
  );
});
