import {
  ErrorBody,
  errorDetail,
  ErrorFamily,
  FAMILY_STATUS,
  RequestConflict,
  RequestInvalid,
  ServerFailure,
  ServiceUnavailable,
} from '@mechane/protocol';
import { HttpHeader } from '@mechane/records';
import { DateTime, Duration, Schema } from 'effect';
import { authenticationChallenge } from './authentication-challenge.ts';
import { RequestBodyTooLarge } from './body.ts';

type FailureResponseInput = { readonly failure: unknown; readonly request: Request };
const UNAVAILABLE_MESSAGE = 'The service could not complete this request';
const ReasonFailure = Schema.Union([RequestInvalid, RequestConflict]);

const SandboxErrorMetadata = Schema.Struct({
  name: Schema.Literal('ManagedSandboxResponseError'),
  action: Schema.Literals(['start', 'touch', 'release', 'delete', 'inspect']),
  status: Schema.Int.check(Schema.isBetween({ minimum: 100, maximum: 599 })),
});

const PostgresErrorMetadata = Schema.Struct({
  code: Schema.String.check(Schema.isPattern(/^[0-9A-Z]{5}$/u)),
  severity: Schema.Literals(['ERROR', 'FATAL', 'PANIC']),
});

const FAILURE_MESSAGES: Readonly<Partial<Record<ServerFailure['_tag'], string>>> = {
  KeyMissing: 'Sign in to continue, or run mechane auth login.',
  KeyUnrecognized: 'The API key is not recognized. Run mechane auth login to replace it.',
  KeyRevoked: 'The API key was revoked. Run mechane auth login to replace it.',
  IdentityNotAdmitted: 'This identity is not admitted to the installation.',
  WorkspaceNotFound: 'The workspace is not available to this account.',
  ProgramNotFound: 'The program or revision is unavailable to this account.',
  WorkspaceOwnerRequired: 'A workspace owner is required for this operation.',
  DeviceApprovalNotFound: 'The device approval expired or was already claimed. Start again in the CLI.',
  ServiceUnavailable: UNAVAILABLE_MESSAGE,
};

function failureMessage(failure: ServerFailure): string {
  if (failure._tag === 'KeyExpired') {
    return `The API key expired at ${DateTime.formatIso(failure.expiresAt)}. Run mechane auth login to replace it.`;
  }

  if (Schema.is(ReasonFailure)(failure)) {
    return failure.reason;
  }

  if (failure._tag === 'RateLimited') {
    const seconds = Math.ceil(Duration.toSeconds(failure.retryAfterSeconds));

    return `Too many requests. Try again in ${seconds} seconds.`;
  }

  return FAILURE_MESSAGES[failure._tag] ?? failure._tag;
}

function publicFailure({ failure, request }: FailureResponseInput): ServerFailure {
  if (failure instanceof RequestBodyTooLarge) {
    return new RequestInvalid({ reason: failure.reason });
  }

  if (Schema.is(ServerFailure)(failure)) {
    return failure;
  }

  recordFailure(failure, { event: 'request.failed', method: request.method, path: new URL(request.url).pathname });

  return new ServiceUnavailable({ reason: UNAVAILABLE_MESSAGE });
}

export function respondFailure({ failure, request }: FailureResponseInput): Response {
  const headers = new Headers({ [HttpHeader.CacheControl]: 'no-store' });
  const reported = publicFailure({ failure, request });
  const detail = errorDetail({ failure: reported, message: failureMessage(reported) });

  if (detail.family === ErrorFamily.Unauthenticated) {
    headers.set(HttpHeader.WwwAuthenticate, authenticationChallenge({ request }));
  }

  if (reported._tag === 'RateLimited') {
    const seconds = Math.ceil(Duration.toSeconds(reported.retryAfterSeconds));

    headers.set(HttpHeader.RetryAfter, String(seconds));
  }

  return Response.json(Schema.encodeSync(ErrorBody)({ error: detail }), {
    status: FAMILY_STATUS[detail.family],
    headers,
  });
}

type SessionDeliveryFailure = {
  readonly operation: 'open' | 'dispatch' | 'reconcile';
  readonly failure: unknown;
  readonly workspaceId: string;
  readonly sessionId: string;
};

export function reportSessionDeliveryFailure({
  operation,
  failure,
  workspaceId,
  sessionId,
}: SessionDeliveryFailure): void {
  recordFailure(failure, { event: 'managed.session.delivery_failed', operation, workspaceId, sessionId });
}

export function reportRecoveryFailure(step: string, failure: unknown): void {
  recordFailure(failure, { event: 'managed.recovery.failed', step });
}

function recordFailure(failure: unknown, fields: Readonly<Record<string, string>>): void {
  try {
    console.error({ ...fields, ...failureMetadata(failure) });
  } catch {
    // Reporting must not replace the original failure or interrupt sibling recovery.
  }
}

function failureMetadata(failure: unknown) {
  if (Schema.is(SandboxErrorMetadata)(failure)) {
    return { errorType: failure.name, sandboxStatus: failure.status, sandboxAction: failure.action };
  }

  if (Schema.is(ServerFailure)(failure)) {
    return { errorType: failure._tag };
  }

  if (failure instanceof TypeError) {
    return { errorType: 'TypeError' };
  }

  return { errorType: failure instanceof Error ? 'Error' : 'UnknownFailure', ...postgresFailureMetadata(failure) };
}

function postgresFailureMetadata(failure: unknown) {
  if (!Schema.is(PostgresErrorMetadata)(failure)) {
    return {};
  }

  return { sqlState: failure.code, severity: failure.severity };
}
