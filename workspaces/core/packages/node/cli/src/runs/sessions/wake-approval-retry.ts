import type { ClientFailure } from '@mechane/client';
import { ErrorFamily } from '@mechane/protocol';
import { Match } from 'effect';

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
