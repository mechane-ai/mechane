import type { ClientFailure } from '@mechane/client';
import { ErrorFamily } from '@mechane/protocol';
import { Duration, Match } from 'effect';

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

type WakeApprovalFailure = { readonly failure: ClientFailure };

export function isWakeApprovalRetryable({ failure }: WakeApprovalFailure): boolean {
  return Match.valueTags(failure, RETRYABLE_FAILURES);
}

export const FIRST_WAKE_APPROVAL_POLL = Duration.seconds(2);

const MAXIMUM_POLL_INTERVAL = Duration.seconds(30);
const POLL_INTERVAL_GROWTH = 2;

type PollInterval = { readonly interval: Duration.Duration };

export function nextWakeApprovalPoll({ interval }: PollInterval): Duration.Duration {
  const longer = Duration.times(interval, POLL_INTERVAL_GROWTH);

  return Duration.min(longer, MAXIMUM_POLL_INTERVAL);
}
