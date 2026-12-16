import { HttpHeader } from '@mechane/records';
import { Schema, Struct } from 'effect';
import { createHash } from 'node:crypto';
import { assertManagedModelOptions } from './managed-options.ts';
import type { ManagedModelOptions } from './model-effort.ts';
import type { ModelGatewayConfiguration, ModelOffer } from './offers.ts';
import type { ManagedExecution } from './provider-types.ts';

export function selectOffer(offer: ModelOffer, options: ManagedModelOptions): ModelOffer {
  assertManagedModelOptions(offer, options);

  if (options.speed !== 'fast' || offer.fastPricing === undefined) {
    return offer;
  }

  // Fast pricing is independent of standard pricing, including absence of a known list price.
  return { ...Struct.omit(offer, ['listPrice', 'cacheWriteOneHourMicrosPerMillionTokens']), ...offer.fastPricing };
}

export function modelRequestFingerprint(model: string, body: string): string {
  return createHash('sha256')
    .update('{"body":')
    .update(JSON.stringify(body))
    .update(',"model":')
    .update(JSON.stringify(model))
    .update('}')
    .digest('hex');
}

const WireEffort = Schema.optionalKey(Schema.NullOr(Schema.String));
const EffortConfiguration = Schema.optionalKey(Schema.NullOr(Schema.Struct({ effort: WireEffort })));

const ModelRequest = Schema.fromJsonString(
  Schema.Struct({
    model: Schema.NonEmptyString,
    speed: Schema.optionalKey(Schema.NullOr(Schema.String)),
    reasoning_effort: WireEffort,
    reasoning: EffortConfiguration,
    output_config: EffortConfiguration,
  }),
);

const decodeRequest = Schema.decodeUnknownSync(ModelRequest);

export function matchesRequest(body: string, offer: ModelOffer, execution: ManagedExecution): boolean {
  const request = decodeRequest(body);

  const hasRequestedSpeed = (request.speed ?? 'standard') === (execution.speed ?? 'standard');

  if (request.model !== offer.id || !hasRequestedSpeed) {
    return false;
  }

  if (execution.effort === undefined) {
    return true;
  }

  if (offer.protocol === 'anthropic-messages') {
    return request.output_config?.effort === execution.effort;
  }

  return (request.reasoning_effort ?? request.reasoning?.effort) === execution.effort;
}

export function resourceUrl(resource: RequestInfo | URL): string {
  if (resource instanceof Request) {
    return resource.url;
  }

  return String(resource);
}

export function requestHeaders(
  init: RequestInit,
  offer: ModelOffer,
  configuration: ModelGatewayConfiguration,
  credential: string,
) {
  const headers = new Headers(init.headers);

  headers.delete(HttpHeader.Authorization);
  headers.delete(HttpHeader.ApiKey);

  if (offer.protocol === 'anthropic-messages' && configuration.model.credentials.type === 'static') {
    headers.set(HttpHeader.ApiKey, credential);
  } else {
    headers.set(HttpHeader.Authorization, `Bearer ${credential}`);
  }

  return headers;
}
