import { retryAssistantCall } from '@earendil-works/pi-ai/utils/retry';
import { createManagedModels } from '@mechane/model-gateway';
import { HttpHeader, MediaType } from '@mechane/records';
import { Redacted } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createExecutionGate } from '../src/managed/execution-gate.ts';

const offer = {
  id: 'fixture',
  contextWindowTokens: 4000,
  maxOutputTokens: 500,
  inputMicrosPerMillionTokens: 1_000_000,
  outputMicrosPerMillionTokens: 2_000_000,
  cacheReadMicrosPerMillionTokens: 0,
  cacheWriteMicrosPerMillionTokens: 0,
} as const;

const execution = {
  model: offer.id,
  runtimeMechId: 'runtime',
  activationId: 'activation',
  sessionId: 'session',
  providerSessionId: 'provider',
  threadId: 'thread',
  eventId: 'event',
  epoch: 1,
} as const;

const attempt = {
  ...execution,
  provider: 'mechane',
  generationTaskId: execution.eventId,
  attemptOrdinal: 1,
  reservedMicros: 5000,
  accountingDate: '2026-01-01',
  createdAt: '2026-01-01T00:00:00Z',
  actualMicros: null,
  upstreamUsage: null,
  refusalReason: null,
  dispatchedAt: null,
  settledAt: null,
  releasedAt: null,
} as const;

async function unexpected(): Promise<never> {
  throw new Error('Unexpected control operation');
}

void test('lost usage acknowledgements never repeat a paid completion', { timeout: 5000 }, async (context) => {
  const usage = { prompt_tokens: 3, completion_tokens: 2 };
  const chunk = {
    model: offer.id,
    choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage,
  };
  const body = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  const provider = context.mock.method(
    globalThis,
    'fetch',
    async () => new Response(body, { headers: { [HttpHeader.ContentType]: MediaType.EventStream } }),
  );
  const credentials = { type: 'static', apiKey: Redacted.make('fixture'), forwardMetadata: [] } as const;
  const expectedReceipt = { upstreamUsage: usage, actualMicros: 7, listCostPicodollars: null };
  const writes: Array<unknown> = [];
  const gate = createExecutionGate({
    acquire: async () => ({ epoch: execution.epoch, signal: context.signal }),
    epoch: async () => execution.epoch,
    async release() {
      throw Object.assign(new Error('Slot release interrupted'), { code: 'ECONNRESET' });
    },
  });
  const models = createManagedModels({
    configuration: { model: { upstreamUrl: 'https://provider.invalid', offers: [offer], credentials } },
    workspaceId: 'workspace',
    withRequest: async (_id, signal, run) => {
      await gate.run(signal, async (active) => await run(async () => execution, active));
    },
    beginModelSpan: async () => ({ finish: async (): Promise<void> => undefined }),
    withControl: async (operation) =>
      await operation({
        managed: { sessions: { assertionContext: unexpected } },
        getProviderAttempt: unexpected,
        releaseUnusedProviderAttempt: unexpected,
        releaseUnsentManagedDispatch: unexpected,
        markManagedUsageUnconfirmed: unexpected,
        reserveManagedProviderAttempt: async (input) => ({
          status: 'admitted',
          wasCreated: true,
          attempt: { ...attempt, ...input, state: 'reserved' },
        }),
        async markProviderAttemptDispatched({ usageTimeoutMs: _timeout, ...identity }) {
          Object.assign(expectedReceipt, identity);

          return { ...attempt, ...identity, state: 'dispatched', dispatchedAt: attempt.createdAt, wasMarked: true };
        },
        async settleProviderAttempt(receipt) {
          const written = structuredClone(receipt);

          writes.push(written);
          throw Object.assign(new Error('Receipt write interrupted'), { code: 'ECONNRESET' });
        },
      }),
  });
  const model = models.getModel('mechane', offer.id);

  assert.ok(model);

  const result = await retryAssistantCall(
    () =>
      models.completeSimple(
        model,
        { messages: [{ role: 'user', content: 'hello', timestamp: 1 }] },
        { sessionId: execution.providerSessionId, signal: context.signal },
      ),
    { enabled: true, maxRetries: 2, baseDelayMs: 0 },
    context.signal,
  );

  assert.equal(provider.mock.calls.length, 1);
  assert.equal(result.stopReason, 'error');
  assert.deepEqual(writes, [expectedReceipt, expectedReceipt]);
});
