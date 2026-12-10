import { managedOfferAliases, resolveManagedModel } from '@mechane/model-gateway';
import type { ManagedEffort, ModelOffer } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';
import type { ManagedRequest } from './types.ts';

const DEFAULT_MODEL_PAGE_LIMIT = 20;
const EPOCH_TIMESTAMP = '1970-01-01T00:00:00Z';

const ModelLifecycle = Schema.Literals(['active', 'deprecated', 'retired']);

const ModelListQuery = Schema.Struct({
  'before_id': Schema.optionalKey(Schema.String),
  'after_id': Schema.optionalKey(Schema.String),
  'limit': Schema.optionalKey(Schema.Int),
  'lifecycle[]': Schema.optionalKey(Schema.Array(ModelLifecycle)),
});

type CapabilitySupport = { readonly supported: boolean };

type ManagedModelCapabilities = {
  readonly batch: CapabilitySupport;
  readonly citations: CapabilitySupport;
  readonly code_execution: CapabilitySupport;
  readonly context_management: {
    readonly clear_thinking_20251015: null;
    readonly clear_tool_uses_20250919: null;
    readonly compact_20260112: null;
    readonly supported: boolean;
  };
  readonly effort: {
    readonly supported: boolean;
    readonly low: CapabilitySupport;
    readonly medium: CapabilitySupport;
    readonly high: CapabilitySupport;
    readonly xhigh: CapabilitySupport;
    readonly max: CapabilitySupport;
  };
  readonly image_input: CapabilitySupport;
  readonly pdf_input: CapabilitySupport;
  readonly server_tools: {
    readonly supported: boolean;
    readonly code_execution: CapabilitySupport;
    readonly web_search: CapabilitySupport;
  };
  readonly structured_outputs: CapabilitySupport;
  readonly thinking: {
    readonly supported: boolean;
    readonly types: {
      readonly adaptive: CapabilitySupport;
      readonly between_tools: CapabilitySupport;
      readonly disabled: CapabilitySupport;
      readonly enabled: CapabilitySupport;
    };
  };
};

export type ManagedModelInfo = {
  readonly id: string;
  readonly type: 'model';
  readonly display_name: string;
  readonly created_at: string;
  readonly lifecycle: 'active';
  readonly deprecated_at: null;
  readonly retires_at: null;
  readonly line: null;
  readonly max_input_tokens: number;
  readonly max_tokens: number;
  readonly reasoning: boolean;
  readonly efforts: ReadonlyArray<ManagedEffort>;
  readonly default_effort: ManagedEffort | null;
  readonly aliases: ReadonlyArray<string>;
  readonly fast_mode: boolean;
  readonly capabilities: ManagedModelCapabilities;
};

export type ManagedModelListResponse = {
  readonly data: ReadonlyArray<ManagedModelInfo>;
  readonly first_id: string | null;
  readonly has_more: boolean;
  readonly last_id: string | null;
};

type ModelRouteInput = Pick<ManagedRequest, 'operation' | 'params' | 'query'> & {
  readonly configuration: { readonly model: { readonly offers: ReadonlyArray<ModelOffer> } };
};

function support(supported: boolean): CapabilitySupport {
  return { supported };
}

function toModelInfo(offers: ReadonlyArray<ModelOffer>, offer: ModelOffer): ManagedModelInfo {
  const efforts = offer.efforts ?? [];
  const supportedEfforts = new Set<ManagedEffort>(efforts);
  const supportsReasoning = efforts.length > 0;
  const supportsFastMode = offer.protocol === 'anthropic-messages' && offer.fastPricing !== undefined;
  const aliases = managedOfferAliases(offers, offer);

  return {
    id: offer.id,
    type: 'model',
    display_name: offer.id,
    created_at: EPOCH_TIMESTAMP,
    lifecycle: 'active',
    deprecated_at: null,
    retires_at: null,
    line: null,
    max_input_tokens: offer.contextWindowTokens,
    max_tokens: offer.maxOutputTokens,
    reasoning: supportsReasoning,
    efforts: [...efforts],
    default_effort: offer.defaultEffort ?? null,
    aliases: [...aliases],
    fast_mode: supportsFastMode,
    capabilities: {
      batch: support(false),
      citations: support(false),
      code_execution: support(false),
      context_management: {
        clear_thinking_20251015: null,
        clear_tool_uses_20250919: null,
        compact_20260112: null,
        supported: false,
      },
      effort: {
        supported: supportsReasoning,
        low: support(supportedEfforts.has('low')),
        medium: support(supportedEfforts.has('medium')),
        high: support(supportedEfforts.has('high')),
        xhigh: support(supportedEfforts.has('xhigh')),
        max: support(supportedEfforts.has('max')),
      },
      image_input: support(offer.supportsImages === true),
      pdf_input: support(true),
      server_tools: { supported: false, code_execution: support(false), web_search: support(false) },
      structured_outputs: support(false),
      thinking: {
        supported: supportsReasoning,
        types: {
          adaptive: support(supportsReasoning),
          between_tools: support(false),
          disabled: support(true),
          enabled: support(supportsReasoning),
        },
      },
    },
  };
}

function emptyPage(): ManagedModelListResponse {
  return { data: [], first_id: null, has_more: false, last_id: null };
}

function listModels(offers: ReadonlyArray<ModelOffer>, rawQuery: ManagedRequest['query']): ManagedModelListResponse {
  const query = Schema.decodeUnknownSync(ModelListQuery)(rawQuery);
  const lifecycles = query['lifecycle[]'];

  if (lifecycles !== undefined && !lifecycles.includes('active')) {
    return emptyPage();
  }

  if (query.after_id !== undefined && query.before_id !== undefined) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Cannot combine after_id and before_id cursors');
  }

  const limit = query.limit ?? DEFAULT_MODEL_PAGE_LIMIT;
  let windowOffers = offers;
  let hasMore = false;

  if (query.after_id !== undefined) {
    const cursor = resolveManagedModel(offers, query.after_id);
    const index = cursor === undefined ? -1 : offers.indexOf(cursor);

    if (index === -1) {
      return emptyPage();
    }

    const remaining = offers.slice(index + 1);

    hasMore = remaining.length > limit;
    windowOffers = remaining.slice(0, limit);
  } else if (query.before_id !== undefined) {
    const cursor = resolveManagedModel(offers, query.before_id);
    const index = cursor === undefined ? -1 : offers.indexOf(cursor);

    if (index <= 0) {
      return emptyPage();
    }

    const preceding = offers.slice(0, index);

    hasMore = preceding.length > limit;
    windowOffers = preceding.slice(Math.max(0, preceding.length - limit));
  } else {
    hasMore = offers.length > limit;
    windowOffers = offers.slice(0, limit);
  }

  const models = windowOffers.map((offer) => toModelInfo(offers, offer));
  const first = models[0];
  const last = models.at(-1);

  return { data: models, first_id: first?.id ?? null, has_more: hasMore, last_id: last?.id ?? null };
}

export function handleModels({
  operation,
  params,
  query,
  configuration,
}: ModelRouteInput): ManagedModelListResponse | ManagedModelInfo {
  const offers = configuration.model.offers;

  if (operation === 'models_list') {
    return listModels(offers, query);
  }

  if (operation === 'models_get') {
    const modelId = params['model_id'];

    if (modelId === undefined || modelId.length === 0) {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Model not found');
    }

    const offer = resolveManagedModel(offers, modelId);

    if (offer === undefined) {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Model not found');
    }

    return toModelInfo(offers, offer);
  }

  throw new ManagedHttpError(HttpStatusCode.NotFound, 'Unknown model operation');
}
