import { matchManagedRoute } from '@mechane/managed-protocol';
import type { ModelOffer } from '@mechane/model-gateway';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ManagedHttpError } from '../src/managed/http-error.ts';
import { handleModels } from '../src/managed/models.ts';
import type { ManagedModelInfo, ManagedModelListResponse } from '../src/managed/models.ts';
import { requireManagedHeaders } from '../src/managed/wire.ts';

const TEST_TIMEOUT_MS = 5000;
const BASE_RATES = {
  inputMicrosPerMillionTokens: 2_000_000,
  outputMicrosPerMillionTokens: 10_000_000,
  cacheReadMicrosPerMillionTokens: 100_000,
  cacheWriteMicrosPerMillionTokens: 2_500_000,
} as const;

const OFFER_SONNET = {
  ...BASE_RATES,
  id: 'anthropic/claude-sonnet-5.5',
  aliases: ['claude-sonnet-4-6'],
  contextWindowTokens: 200_000,
  maxOutputTokens: 16_384,
  supportsImages: true,
  protocol: 'anthropic-messages',
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  fastPricing: BASE_RATES,
} as const satisfies ModelOffer;

const OFFER_HAIKU = {
  ...BASE_RATES,
  id: 'anthropic/claude-haiku-5.5',
  aliases: ['claude-haiku-4-5'],
  contextWindowTokens: 100_000,
  maxOutputTokens: 8192,
} as const satisfies ModelOffer;

const OFFER_OPENAI = {
  ...BASE_RATES,
  id: 'openai/gpt-6.1-sol',
  contextWindowTokens: 200_000,
  maxOutputTokens: 16_384,
  efforts: ['high', 'xhigh'],
} as const satisfies ModelOffer;

const MODEL_OFFERS: ReadonlyArray<ModelOffer> = [OFFER_SONNET, OFFER_HAIKU, OFFER_OPENAI];
const CONFIGURATION = { model: { offers: MODEL_OFFERS } } as const;

function assertModelList(value: ManagedModelListResponse | ManagedModelInfo): ManagedModelListResponse {
  assert.ok('data' in value);

  return value;
}

function assertModelInfo(value: ManagedModelListResponse | ManagedModelInfo): ManagedModelInfo {
  assert.ok(!('data' in value));

  return value;
}

void test(
  'GET /v1/models exposes efforts, default_effort, reasoning, aliases, and Anthropic capabilities',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const matched = matchManagedRoute({ method: HttpMethod.Get, pathname: '/v1/models', isConsole: false });

    assert.ok(Option.isSome(matched));
    assert.equal(matched.value.operation, 'models_list');

    const response = assertModelList(
      handleModels({
        operation: matched.value.operation,
        params: matched.value.params,
        query: {},
        configuration: CONFIGURATION,
      }),
    );

    assert.equal(response.data.length, MODEL_OFFERS.length);
    assert.equal(response.first_id, OFFER_SONNET.id);
    assert.equal(response.last_id, OFFER_OPENAI.id);
    assert.equal(response.has_more, false);

    const [sonnet, haiku, openai] = response.data;

    assert.ok(sonnet !== undefined && haiku !== undefined && openai !== undefined);

    assert.equal(sonnet.type, 'model');
    assert.equal(sonnet.reasoning, true);
    assert.deepEqual(sonnet.efforts, ['low', 'medium', 'high']);
    assert.equal(sonnet.default_effort, 'medium');
    assert.deepEqual(sonnet.aliases, ['claude-sonnet-4-6', 'claude-sonnet-5-5']);
    assert.equal(sonnet.fast_mode, true);
    assert.equal(sonnet.max_input_tokens, OFFER_SONNET.contextWindowTokens);
    assert.equal(sonnet.max_tokens, OFFER_SONNET.maxOutputTokens);
    assert.equal(sonnet.capabilities.effort.supported, true);
    assert.equal(sonnet.capabilities.effort.low.supported, true);
    assert.equal(sonnet.capabilities.effort.medium.supported, true);
    assert.equal(sonnet.capabilities.effort.high.supported, true);
    assert.equal(sonnet.capabilities.effort.xhigh.supported, false);
    assert.equal(sonnet.capabilities.effort.max.supported, false);
    assert.equal(sonnet.capabilities.image_input.supported, true);

    assert.equal(haiku.reasoning, false);
    assert.deepEqual(haiku.efforts, []);
    assert.equal(haiku.default_effort, null);
    assert.equal(haiku.fast_mode, false);
    assert.equal(haiku.capabilities.effort.supported, false);
    assert.equal(haiku.capabilities.image_input.supported, false);

    assert.equal(openai.reasoning, true);
    assert.deepEqual(openai.efforts, ['high', 'xhigh']);
    assert.equal(openai.default_effort, null);
    assert.equal(openai.capabilities.effort.xhigh.supported, true);
  },
);

void test(
  'GET /v1/models paginates with limit, after_id, before_id, and filters lifecycle',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const firstPage = assertModelList(
      handleModels({ operation: 'models_list', params: {}, query: { limit: 2 }, configuration: CONFIGURATION }),
    );

    assert.deepEqual(
      firstPage.data.map((model) => model.id),
      [OFFER_SONNET.id, OFFER_HAIKU.id],
    );
    assert.equal(firstPage.has_more, true);
    assert.equal(firstPage.last_id, OFFER_HAIKU.id);

    const nextPage = assertModelList(
      handleModels({
        operation: 'models_list',
        params: {},
        query: { after_id: OFFER_HAIKU.id, limit: 2 },
        configuration: CONFIGURATION,
      }),
    );

    assert.deepEqual(
      nextPage.data.map((model) => model.id),
      [OFFER_OPENAI.id],
    );
    assert.equal(nextPage.has_more, false);

    const previousPage = assertModelList(
      handleModels({
        operation: 'models_list',
        params: {},
        query: { before_id: OFFER_OPENAI.id, limit: 1 },
        configuration: CONFIGURATION,
      }),
    );

    assert.deepEqual(
      previousPage.data.map((model) => model.id),
      [OFFER_HAIKU.id],
    );
    assert.equal(previousPage.has_more, true);

    const retiredOnly = assertModelList(
      handleModels({
        operation: 'models_list',
        params: {},
        query: { 'lifecycle[]': ['retired'] },
        configuration: CONFIGURATION,
      }),
    );

    assert.deepEqual(retiredOnly, { data: [], first_id: null, has_more: false, last_id: null });
  },
);

void test(
  'GET /v1/models/{model_id} resolves encoded canonical IDs, aliases, and returns 404 for unknown models',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    const encodedMatch = matchManagedRoute({
      method: HttpMethod.Get,
      pathname: '/v1/models/anthropic%2Fclaude-sonnet-5.5',
      isConsole: false,
    });

    assert.ok(Option.isSome(encodedMatch));
    assert.equal(encodedMatch.value.operation, 'models_get');
    assert.equal(encodedMatch.value.params['model_id'], OFFER_SONNET.id);

    const byCanonical = assertModelInfo(
      handleModels({
        operation: encodedMatch.value.operation,
        params: encodedMatch.value.params,
        query: {},
        configuration: CONFIGURATION,
      }),
    );

    assert.equal(byCanonical.id, OFFER_SONNET.id);
    assert.deepEqual(byCanonical.efforts, ['low', 'medium', 'high']);
    assert.equal(byCanonical.default_effort, 'medium');

    const aliasMatch = matchManagedRoute({
      method: HttpMethod.Get,
      pathname: '/v1/models/claude-sonnet-4-6',
      isConsole: false,
    });

    assert.ok(Option.isSome(aliasMatch));

    const byAlias = assertModelInfo(
      handleModels({
        operation: aliasMatch.value.operation,
        params: aliasMatch.value.params,
        query: {},
        configuration: CONFIGURATION,
      }),
    );

    assert.equal(byAlias.id, OFFER_SONNET.id);

    assert.throws(
      () =>
        handleModels({
          operation: 'models_get',
          params: { model_id: 'unknown-model' },
          query: {},
          configuration: CONFIGURATION,
        }),
      (error: unknown) => error instanceof ManagedHttpError && error.status === HttpStatusCode.NotFound,
    );
  },
);

void test(
  '/v1/models accepts requests with or without anthropic-beta and anthropic-version, rejecting unsupported versions',
  { timeout: TEST_TIMEOUT_MS },
  () => {
    assert.doesNotThrow(() =>
      requireManagedHeaders(new Request('https://mechane.example.invalid/v1/models'), '/v1/models'),
    );
    assert.doesNotThrow(() =>
      requireManagedHeaders(
        new Request('https://mechane.example.invalid/v1/models', {
          headers: { [HttpHeader.AnthropicVersion]: '2023-06-01' },
        }),
        '/v1/models',
      ),
    );
    assert.throws(
      () =>
        requireManagedHeaders(
          new Request('https://mechane.example.invalid/v1/models', {
            headers: { [HttpHeader.AnthropicVersion]: '1999-01-01' },
          }),
          '/v1/models',
        ),
      (error: unknown) => error instanceof ManagedHttpError && error.status === HttpStatusCode.BadRequest,
    );
  },
);
