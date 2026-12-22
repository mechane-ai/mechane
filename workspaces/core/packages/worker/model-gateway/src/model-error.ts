import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import type { ManagedWireObject } from './offers.ts';

type ModelErrorType =
  | 'billing_error'
  | 'model_overloaded_error'
  | 'model_rate_limited_error'
  | 'model_request_failed_error';

type ModelFailure = { readonly type: ModelErrorType; readonly message: string };

export const ModelRejection = {
  SealedRun: 'sealed_run_refused',
  Invalid: 'model_request_invalid',
  Overflow: 'context_length_exceeded',
  Credit: 'provider_credit_exhausted',
  RateLimit: 'model_rate_limited',
  Unavailable: 'model_service_unavailable',
  Missing: 'model_not_found',
  Forbidden: 'model_access_denied',
  Credential: 'model_credential_rejected',
  Overloaded: 'model_overloaded',
} as const;

const failed = 'model_request_failed_error';
const rateLimit: Readonly<ModelFailure> = {
  type: 'model_rate_limited_error',
  message: 'The model gateway rate-limited the request',
};

const knownFailures: ReadonlyMap<string, ModelFailure> = new Map([
  ['model_reservation_failed', { type: failed, message: 'The model allowance reservation could not be confirmed' }],
  ['model_dispatch_failed', { type: failed, message: 'The model dispatch could not be confirmed' }],
  [
    'model_delivery_unconfirmed',
    { type: failed, message: 'The model request may have been sent. Check its receipt before trying again.' },
  ],
  ['gateway_credential_failed', { type: failed, message: 'The configured gateway credential supplier failed' }],
  [ModelRejection.SealedRun, { type: failed, message: 'The sealed run cannot authorize another model request' }],
  [ModelRejection.Credit, { type: 'billing_error', message: 'The model gateway ran out of credit' }],
  ['workspace_allowance', { type: 'billing_error', message: 'The workspace reached its model spending limit' }],
  ['mech_allowance', { type: 'billing_error', message: 'The agent reached its model spending limit' }],
  [ModelRejection.Overloaded, { type: 'model_overloaded_error', message: 'The model provider is overloaded' }],
  [ModelRejection.RateLimit, rateLimit],
  [ModelRejection.Unavailable, { type: failed, message: 'The model gateway is temporarily unavailable' }],
  [ModelRejection.Invalid, { type: failed, message: 'The model gateway rejected the request' }],
  [ModelRejection.Credential, { type: failed, message: 'Check the model credential configured on this installation' }],
  [ModelRejection.Forbidden, { type: failed, message: 'The configured credential lacks access to the selected model' }],
  [ModelRejection.Missing, { type: failed, message: 'The selected model is unavailable at the configured gateway' }],
  [ModelRejection.Overflow, { type: failed, message: 'The conversation exceeds the selected model’s context window' }],
  ['workspace_suspended', { type: failed, message: 'The workspace is suspended' }],
  ['mech_disabled', { type: failed, message: 'The agent is disabled' }],
]);

const modelHttpFailures: ReadonlyMap<number, string> = new Map([
  [HttpStatusCode.BadRequest, ModelRejection.Invalid],
  [HttpStatusCode.Unauthorized, ModelRejection.Credential],
  [HttpStatusCode.PaymentRequired, ModelRejection.Credit],
  [HttpStatusCode.Forbidden, ModelRejection.Forbidden],
  [HttpStatusCode.NotFound, ModelRejection.Missing],
  [HttpStatusCode.PayloadTooLarge, ModelRejection.Overflow],
  [HttpStatusCode.TooManyRequests, ModelRejection.RateLimit],
  [HttpStatusCode.Unavailable, ModelRejection.Unavailable],
  [HttpStatusCode.Overloaded, ModelRejection.Overloaded],
]);

const streamFailures: ReadonlyMap<string, string> = new Map([
  ...Array.from(modelHttpFailures, ([status, reason]) => [String(status), reason] as const),
  ['invalid_request_error', ModelRejection.Invalid],
  ['request_too_large', ModelRejection.Overflow],
  ['GoUsageLimitError', ModelRejection.Credit],
  ['FreeUsageLimitError', ModelRejection.Credit],
  ['1308', ModelRejection.Credit],
  ['insufficient_quota', ModelRejection.Credit],
  ['billing_error', ModelRejection.Credit],
  ['subscription_sharing_usage_limit_exceeded', ModelRejection.Credit],
  ['subscription_sharing_workplace_individual_usage_limit_exceeded', ModelRejection.Credit],
  ['rate_limit_exceeded', ModelRejection.RateLimit],
  ['rate_limit_error', ModelRejection.RateLimit],
  ['overloaded_error', ModelRejection.Overloaded],
  ['invalid_api_key', ModelRejection.Credential],
  ['authentication_error', ModelRejection.Credential],
  ['permission_denied', ModelRejection.Forbidden],
  ['permission_error', ModelRejection.Forbidden],
  ['model_not_found', ModelRejection.Missing],
  ['context_length_exceeded', ModelRejection.Overflow],
]);

// Other fields can carry partial output or usage alongside the error.
const decodeStreamError = Schema.decodeUnknownResult(
  Schema.Struct({
    type: Schema.optionalKey(Schema.Literal('error')),
    request_id: Schema.optionalKey(Schema.String),
    error: Schema.Struct({
      type: Schema.optionalKey(Schema.NullOr(Schema.String)),
      code: Schema.optionalKey(Schema.NullOr(Schema.Union([Schema.String, Schema.Number]))),
      message: Schema.optionalKey(Schema.String),
      param: Schema.optionalKey(Schema.Unknown),
      metadata: Schema.optionalKey(Schema.Unknown),
    }),
  }),
  { onExcessProperty: 'error' },
);

const decodeErrorBody = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

export function transientRejection(reason: string | undefined) {
  return (
    reason === ModelRejection.RateLimit || reason === ModelRejection.Unavailable || reason === ModelRejection.Overloaded
  );
}

export function modelHttpFailure(status: number, body: string): string | undefined {
  const fallback = modelHttpFailures.get(status);
  const mayCompact = fallback === ModelRejection.Invalid || fallback === ModelRejection.Overflow;

  if (!transientRejection(fallback) && !mayCompact) {
    return fallback;
  }

  if (body.trim() === '' || (mayCompact && !body.includes('{') && !body.trimStart().startsWith('['))) {
    return fallback;
  }

  const parsed = decodeErrorBody(body);
  return parsed._tag === 'Success' ? modelStreamFailure(parsed.success, fallback) : undefined;
}

// A gateway may wrap an interrupted upstream stream in a 503. Only consistent,
// understood rejections can authorize another request or a context compaction.
export function modelStreamFailure(event: unknown, httpReason?: string): string | undefined {
  const parsed = decodeStreamError(event);

  if (parsed._tag !== 'Success') {
    return undefined;
  }

  const { type, code } = parsed.success.error;
  const reasons = httpReason === undefined ? [] : [httpReason];

  for (const field of [type, code]) {
    if (field !== undefined && field !== null) {
      const reason = streamFailures.get(String(field));
      if (reason === undefined) {
        return undefined;
      }
      reasons.push(reason);
    }
  }

  const terminal = reasons.find(
    (reason) => !transientRejection(reason) && reason !== ModelRejection.Invalid && reason !== ModelRejection.Overflow,
  );

  if (terminal !== undefined) {
    return terminal;
  }

  if (reasons.some(transientRejection)) {
    return reasons.every(transientRejection) ? reasons.at(-1) : undefined;
  }

  return reasons.includes(ModelRejection.Overflow) ? ModelRejection.Overflow : reasons.at(-1);
}

const REFUSAL_PREFIX = 'model_refusal:';

// Pi matches retries and context overflow against the entire error text.
// Keep the explanation in the model span and send only a fixed signal to Pi.
export function modelErrorSignal(detail: string | undefined) {
  return detail?.startsWith(REFUSAL_PREFIX) === true ? REFUSAL_PREFIX : detail;
}

const RefusalStopDetails = Schema.Struct({
  type: Schema.Literal('refusal'),
  category: Schema.NullOr(Schema.Literals(['cyber', 'bio', 'frontier_llm', 'reasoning_extraction', 'general_harms'])),
  explanation: Schema.NullOr(Schema.String),
});

export function encodeModelRefusal(raw: unknown): string {
  const parsed = Schema.decodeUnknownResult(RefusalStopDetails)(raw);

  if (parsed._tag === 'Success') {
    return `${REFUSAL_PREFIX}${JSON.stringify(parsed.success)}`;
  }

  return `${REFUSAL_PREFIX}null`;
}

export function parseModelRefusal(detail: unknown): { readonly details: ManagedWireObject | null } | null {
  if (typeof detail !== 'string' || !detail.startsWith(REFUSAL_PREFIX)) {
    return null;
  }

  const encoded = detail.slice(REFUSAL_PREFIX.length);

  if (encoded === '' || encoded === 'null') {
    return { details: null };
  }

  try {
    const parsed = Schema.decodeUnknownResult(RefusalStopDetails)(JSON.parse(encoded));

    if (parsed._tag === 'Success') {
      return { details: parsed.success };
    }
  } catch {
    return { details: null };
  }

  return { details: null };
}

export function managedModelError(detail: unknown, retryType: 'exhausted' | 'retrying' = 'exhausted') {
  if (typeof detail === 'string') {
    const error = knownFailures.get(detail);

    if (error !== undefined) {
      return { ...error, retry_status: { type: retryType } };
    }
  }

  return { type: failed, message: 'The model request failed.', retry_status: { type: retryType } };
}
