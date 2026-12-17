import type { Api, Model, ProviderStreams } from '@earendil-works/pi-ai';
import { createModels, createProvider } from '@earendil-works/pi-ai/models';
import { Result, Schema } from 'effect';
import { Sse } from 'effect/encoding';
import { isDeepStrictEqual } from 'node:util';
import { gatewayBase } from './gateway-address.ts';
import { modelStreamFailure } from './model-error.ts';
import type { ModelGatewayConfiguration, ModelOffer } from './offers.ts';

export const MODEL_GATEWAY_AUTH_MARKER = 'managed-transport-credential';

const tokensPerMillion = 1_000_000n;
const microsPerDollar = 1_000_000;
const carriageReturn = 13;
const lineFeed = 10;
const maximumSseBytes = 2_097_152;
// OpenAI strips a BOM at every line start. An ambiguous field cannot prove rejection.
const ambiguousField = /(?:^|[\r\n])\uFEFF/u;

const UsageTokenCount = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: Number.MAX_SAFE_INTEGER }));

const UsageDetails = Schema.Struct({
  cached_tokens: Schema.optionalKey(UsageTokenCount),
  cache_write_tokens: Schema.optionalKey(UsageTokenCount),
  cache_write_1h_tokens: Schema.optionalKey(UsageTokenCount),
  cache_write_5m_tokens: Schema.optionalKey(UsageTokenCount),
});

function writesAccounted(details: typeof UsageDetails.Type | undefined): boolean {
  const written = details?.cache_write_tokens ?? 0;

  return (details?.cache_write_1h_tokens ?? 0) + (details?.cache_write_5m_tokens ?? 0) <= written;
}

const ServerToolUse = Schema.Struct({
  web_search_requests: Schema.optionalKey(UsageTokenCount),
  web_fetch_requests: Schema.optionalKey(UsageTokenCount),
});

export const RawUsage = Schema.Struct({
  prompt_tokens: UsageTokenCount,
  completion_tokens: UsageTokenCount,
  speed: Schema.optionalKey(Schema.Literals(['standard', 'fast'])),
  prompt_tokens_details: Schema.optionalKey(UsageDetails),
  server_tool_use: Schema.optionalKey(ServerToolUse),
}).check(
  Schema.makeFilter(
    (usage) =>
      (usage.prompt_tokens_details?.cached_tokens ?? 0) + (usage.prompt_tokens_details?.cache_write_tokens ?? 0) <=
      usage.prompt_tokens,
  ),
  Schema.makeFilter((usage) => writesAccounted(usage.prompt_tokens_details)),
);

export type RawUsage = typeof RawUsage.Type;

const decodePayload = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));
const decodeUsage = Schema.decodeUnknownSync(RawUsage);

function flatTokenCost(offer: NonNullable<ModelOffer['listPrice']>, usage: RawUsage): bigint {
  const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
  const written = usage.prompt_tokens_details?.cache_write_tokens ?? 0;
  const uncached = Math.max(0, usage.prompt_tokens - cached - written);

  return (
    BigInt(uncached) * BigInt(offer.inputMicrosPerMillionTokens) +
    BigInt(cached) * BigInt(offer.cacheReadMicrosPerMillionTokens) +
    BigInt(written) * BigInt(offer.cacheWriteMicrosPerMillionTokens) +
    BigInt(usage.completion_tokens) * BigInt(offer.outputMicrosPerMillionTokens)
  );
}

function tokenCost(rates: NonNullable<ModelOffer['listPrice']>, usage: RawUsage): bigint | null {
  const base = flatTokenCost(rates, usage);
  const oneHourRate = rates.cacheWriteOneHourMicrosPerMillionTokens ?? rates.cacheWriteMicrosPerMillionTokens;

  if (oneHourRate === rates.cacheWriteMicrosPerMillionTokens) {
    return base;
  }

  const writes = usage.prompt_tokens_details;
  const oneHourWrites = writes?.cache_write_1h_tokens ?? 0;

  if (oneHourWrites + (writes?.cache_write_5m_tokens ?? 0) !== (writes?.cache_write_tokens ?? 0)) {
    return null;
  }

  const adjustment = BigInt(oneHourWrites) * (BigInt(oneHourRate) - BigInt(rates.cacheWriteMicrosPerMillionTokens));

  return base + adjustment;
}

export function sessionListCost(offer: ModelOffer, usage: RawUsage): string | null {
  if (offer.listPrice === undefined) {
    return null;
  }

  return tokenCost(offer.listPrice, usage)?.toString() ?? null;
}

export function charge(offer: ModelOffer, usage: RawUsage | null): number | null {
  const total = usage === null ? null : tokenCost(offer, usage);

  if (total === null) {
    return null;
  }

  const micros = Number((total + tokensPerMillion - 1n) / tokensPerMillion);

  return Number.isSafeInteger(micros) && micros >= 0 ? micros : null;
}

export function reservation(offer: ModelOffer): number {
  const rate = Math.max(
    offer.inputMicrosPerMillionTokens,
    offer.cacheReadMicrosPerMillionTokens,
    offer.cacheWriteMicrosPerMillionTokens,
    offer.cacheWriteOneHourMicrosPerMillionTokens ?? 0,
  );

  const total =
    BigInt(offer.contextWindowTokens) * BigInt(rate) +
    BigInt(offer.maxOutputTokens) * BigInt(offer.outputMicrosPerMillionTokens);

  return Number((total + tokensPerMillion - 1n) / tokensPerMillion);
}

type Rejection = (reason: string) => void;
type OnEvent = (event: unknown) => void;

type UsageObservers = {
  readonly response: Response;
  readonly rejected: Rejection;
  readonly recordUsage: (usage: RawUsage, chunk: unknown) => void;
  readonly verifyChunk: (chunk: unknown) => void;
};

export function usageTransport({ response, rejected, recordUsage, verifyChunk }: UsageObservers): Response {
  return observeGatewayEvents(response, rejected, (parsed) => {
    verifyChunk(parsed);

    if (typeof parsed === 'object' && parsed !== null && 'usage' in parsed && Schema.is(RawUsage)(parsed.usage)) {
      recordUsage(decodeUsage(parsed.usage), parsed);
    }
  });
}

function gatewayEvents(onEvent: OnEvent, rejected: Rejection) {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let hasData = false;
  let hasError = false;
  let reason: string | undefined;
  const parser = Sse.makeParser(
    (frame) => {
      if (frame._tag !== 'Event' || frame.data === '[DONE]') {
        hasData ||= frame._tag === 'Event';
        return;
      }

      const event = Result.getOrUndefined(decodePayload(frame.data));
      if (!isDeepStrictEqual(event, { type: 'ping' })) {
        reason = hasData ? undefined : modelStreamFailure(event);
        hasData = true;
      }

      const isError = typeof event === 'object' && event !== null && 'error' in event && event.error !== null;

      if (frame.event === 'error' || isError) {
        hasError = true;
      } else if (event !== undefined) {
        onEvent(event);
      } else if (!hasError) {
        throw new Error('The model SSE event contains malformed JSON');
      }
    },
    { dispatchEmptyNamedEvents: true, maxEventSize: maximumSseBytes },
  );

  return (bytes: Uint8Array, isFinal: boolean) => {
    const text = decoder.decode(bytes, { stream: !isFinal });

    if (ambiguousField.test(text)) {
      throw new Error('The model SSE field prefix is ambiguous');
    }

    const error = parser.feed(isFinal ? text + '\n\n' : text);
    if (error !== undefined) {
      throw error;
    }

    if (isFinal && reason !== undefined) {
      rejected(reason);
    }

    return hasError;
  };
}

// Pi stops at the first error. Hold it through EOF so later output and usage still count.
export function observeGatewayEvents(response: Response, rejected: Rejection, onEvent: OnEvent): Response {
  const inspect = gatewayEvents(onEvent, rejected);
  let pending = new Uint8Array(0);
  let length = 0;
  let start = 0;
  let atLineStart = true;

  const transport = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      if (length + chunk.length > pending.length && pending.length < maximumSseBytes) {
        const next = new Uint8Array(Math.min(maximumSseBytes, length + Math.max(chunk.length, length)));
        next.set(pending.subarray(0, length));
        pending = next;
      }

      for (const [index, byte] of chunk.entries()) {
        if (length === maximumSseBytes) {
          throw new Error('The model SSE response exceeds the transport limit');
        }

        const isContinuation = index === 0 && pending[length - 1] === carriageReturn && byte === lineFeed;
        pending[length] = byte;
        length += 1;
        if (isContinuation || (byte === carriageReturn && chunk[index + 1] === lineFeed)) {
          continue;
        }

        const isBreak = byte === carriageReturn || byte === lineFeed;

        if (atLineStart && isBreak) {
          if (inspect(pending.subarray(start, length), false)) {
            start = length;
          } else {
            controller.enqueue(pending.slice(0, length));
            length = 0;
          }
        }
        atLineStart = isBreak;
      }
    },
    flush(controller) {
      inspect(pending.subarray(start, length), true);
      if (length > 0) {
        controller.enqueue(pending.subarray(0, length));
      }
    },
  });

  return response.body === null ? response : new Response(response.body.pipeThrough(transport), response);
}

export function gatewayModelRegistry(
  configuration: ModelGatewayConfiguration,
  api: ProviderStreams,
  offers: ReadonlyArray<ModelOffer>,
) {
  const models = createModels();

  const definitions: Array<Model<Api>> = offers.map((offer) => {
    const input: Model<'openai-completions'>['input'] = ['text'];

    if (offer.supportsImages === true) {
      input.push('image');
    }

    return {
      id: offer.id,
      name: offer.id,
      api: offer.protocol ?? 'openai-completions',
      provider: 'mechane',
      baseUrl: gatewayBase(configuration, offer.protocol),
      reasoning: (offer.efforts?.length ?? 0) > 0,
      input,
      contextWindow: offer.contextWindowTokens,
      maxTokens: offer.maxOutputTokens,
      cost: {
        input: offer.inputMicrosPerMillionTokens / microsPerDollar,
        output: offer.outputMicrosPerMillionTokens / microsPerDollar,
        cacheRead: offer.cacheReadMicrosPerMillionTokens / microsPerDollar,
        cacheWrite: offer.cacheWriteMicrosPerMillionTokens / microsPerDollar,
      },
    };
  });

  models.setProvider(
    createProvider({
      id: 'mechane',
      baseUrl: configuration.model.upstreamUrl,
      auth: {
        apiKey: {
          name: 'Configured model gateway',
          resolve: async () => ({ auth: { apiKey: MODEL_GATEWAY_AUTH_MARKER } }),
        },
      },
      models: definitions,
      api,
    }),
  );

  return models;
}
