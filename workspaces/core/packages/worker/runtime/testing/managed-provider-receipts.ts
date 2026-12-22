import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { isContextOverflow } from '@earendil-works/pi-ai/utils/overflow';
import { retryAssistantCall } from '@earendil-works/pi-ai/utils/retry';
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import type { SubmissionId } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import type { ControlStore } from '@mechane/control-store';
import { createManagedModels } from '@mechane/model-gateway';
import type { ManagedRequest } from '@mechane/model-gateway';
import { HttpHeader, HttpStatusCode, MediaType } from '@mechane/records';
import { observeEvent } from '@mechane/utilities';
import { Deferred, Effect, Exit, Redacted, Schema } from 'effect';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { acceptInputs, preflightManagedEvents } from '../src/managed/admission.ts';
import { resumeManagedBudget } from '../src/managed/budget-resume.ts';
import { appendManagedEvent, processManagedEvent } from '../src/managed/event-log/write.ts';
import { createExecutionGate } from '../src/managed/execution-gate.ts';
import { managedModelAccounting } from '../src/managed/model-accounting.ts';
import { sessionModels } from '../src/managed/model-dispatch.ts';
import { CallReceipts, choose, Sessions, Slot } from '../src/managed/scheduler.ts';
import { createManagedSessionView } from '../src/managed/session-view.ts';
import { registerManagedPrimary } from '../src/managed/thread-registration.ts';
import { WEB_TOOLS_DISABLED } from '../src/managed/tools/web-settings.ts';
import { settleManagedSubmission } from '../src/managed/turn-settlement.ts';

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
  hasMcpTools: true,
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

const uncertainResponses = [
  'fetch',
  'stream',
  'timeout',
  'partial',
  'late-output',
  'overflow',
  'mixed-http',
  'upstream-interruption',
  'mixed-overflow',
] as const;
type Failure =
  | 'credential'
  | 'reserve-once'
  | 'reserve-locked'
  | 'mark'
  | 'duplicate'
  | 'usage'
  | 'late-progress'
  | 'late-messages'
  | (typeof uncertainResponses)[number];
type ReceiptState = 'dispatched' | 'settled' | 'pending';
type Identity = Parameters<ControlStore['releaseUnusedProviderAttempt']>[0];

function interrupted(): never {
  throw Object.assign(new Error('Receipt write interrupted'), { code: 'ECONNRESET' });
}

const sealedMicros = 3500;
type Scenario = Failure | ReceiptState | 'sealed' | 'sealed-refused';

function providerLedger(failure: Scenario) {
  let settlementAvailable = failure !== 'pending';
  const records = new Map<string, Awaited<ReturnType<ControlStore['getProviderAttempt']>>>();
  const reservations: Array<Identity> = [];
  const dispatches: Array<Identity> = [];
  const releases: Array<unknown> = [];
  const unconfirmed: Array<Identity> = [];
  const writes: Array<Parameters<ControlStore['settleProviderAttempt']>[0]> = [];

  const receipts: Pick<ControlStore, 'getProviderAttempt' | 'releaseUnusedProviderAttempt'> = {
    async getProviderAttempt({ id }) {
      return records.get(id) ?? null;
    },
    async releaseUnusedProviderAttempt(identity) {
      const released = { ...attempt, ...identity, state: 'released' } as const;
      records.set(identity.id, released);
      releases.push({ kind: 'unused', identity });

      return released;
    },
  };
  const withControl: ManagedRequest['withControl'] = async (operation) =>
    await operation({
      managed: { sessions: { assertionContext: unexpected } },
      ...receipts,
      async getSealedProviderBudget() {
        if (failure === 'sealed-refused') {
          return 'refused';
        }

        if (failure === 'sealed') {
          return { remainingMicros: sealedMicros, deadline: new Date(Date.now() + 60_000).toISOString() };
        }

        return null;
      },
      async reserveManagedProviderAttempt(input) {
        const { id, workspaceId, mechId, requestFingerprint } = input;
        const wasCreated = !records.has(id);
        const reserved = { ...attempt, ...input, state: 'reserved' } as const;

        reservations.push({ id, workspaceId, mechId, requestFingerprint });
        records.set(id, reserved);

        if ((failure === 'reserve-locked' || failure === 'reserve-once') && reservations.length === 1) {
          interrupted();
        }

        if (failure === 'reserve-locked') {
          throw new Error('Lock unavailable');
        }

        return { status: 'admitted', wasCreated, attempt: reserved };
      },
      async markProviderAttemptDispatched({ usageTimeoutMs: _timeout, ...identity }) {
        const marked = {
          ...attempt,
          ...records.get(identity.id),
          ...identity,
          state: 'dispatched',
          dispatchedAt: attempt.createdAt,
        } as const;

        dispatches.push(identity);
        records.set(identity.id, marked);

        if (failure === 'mark') {
          interrupted();
        }

        return { ...marked, wasMarked: failure !== 'duplicate' };
      },
      async releaseUnsentManagedDispatch(identity) {
        releases.push({ kind: 'unsent', identity });

        return { ...attempt, ...identity, state: 'released' };
      },
      async markManagedUsageUnconfirmed(identity) {
        unconfirmed.push(identity);

        return { ...attempt, ...identity, state: 'dispatched' };
      },
      async settleProviderAttempt(receipt) {
        if (!settlementAvailable) {
          interrupted();
        }

        const settled = { ...attempt, ...records.get(receipt.id), ...receipt, state: 'settled' } as const;

        records.set(receipt.id, settled);
        writes.push(structuredClone(receipt));

        if (failure === 'usage') {
          interrupted();
        }

        return settled;
      },
    });

  function restoreSettlement() {
    settlementAvailable = true;
  }

  return { withControl, receipts, reservations, dispatches, releases, unconfirmed, writes, restoreSettlement };
}

function lateMessages() {
  const message = {
    id: 'msg_fixture',
    type: 'message',
    role: 'assistant',
    model: offer.id,
    content: [],
    stop_reason: null,
    usage: { input_tokens: 3, output_tokens: 0 },
  };
  const events = [
    { type: 'message_start', message },
    { type: 'content_block_start', index: 0, content_block: { type: 'text', text: 'ok' } },
    { type: 'content_block_stop', index: 0 },
    { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } },
    { type: 'message_delta', delta: { stop_reason: null }, usage: { input_tokens: 0, output_tokens: 0 } },
    { type: 'message_stop' },
  ];

  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

function fixture(context: TestContext, failure: Scenario) {
  const ledger = providerLedger(failure);
  const usage = { prompt_tokens: 3, completion_tokens: failure === 'overflow' ? Number.MAX_SAFE_INTEGER : 2 };
  const chunk = {
    model: offer.id,
    choices: [{ index: 0, delta: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
    usage,
  };
  const body = `data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`;
  const headers = { [HttpHeader.ContentType]: MediaType.EventStream };
  const provider = context.mock.method(globalThis, 'fetch', async () => {
    if (failure === 'credential') {
      return new Response(null, { status: HttpStatusCode.Unauthorized });
    }

    if (failure === 'fetch' || (failure === 'dispatched' && ledger.dispatches.length === 1)) {
      throw new Error('Connection lost');
    }

    if (failure === 'mixed-http' || failure === 'mixed-overflow') {
      const status = failure === 'mixed-http' ? HttpStatusCode.TooManyRequests : HttpStatusCode.BadRequest;
      return Response.json({ ...chunk, error: { message: 'prompt is too long' } }, { status });
    }

    if (failure === 'late-messages') {
      return new Response(lateMessages(), { headers });
    }

    if (failure === 'late-progress') {
      const progress = {
        model: offer.id,
        choices: [{ index: 0, delta: {}, finish_reason: null }],
        usage: { prompt_tokens: 0, completion_tokens: 0 },
      };
      return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(progress)}\n\ndata: [DONE]\n\n`, {
        headers,
      });
    }

    if (failure === 'upstream-interruption') {
      return Response.json({ error: { code: 'upstream_stream_read_error' } }, { status: HttpStatusCode.Unavailable });
    }

    if (failure === 'timeout') {
      return new Response(null, { status: HttpStatusCode.GatewayTimedOut });
    }

    if (failure === 'partial' || failure === 'late-output' || failure === 'stream') {
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (failure === 'stream') {
            controller.error(new Error('Connection lost'));
            return;
          }

          const partial = { ...chunk, choices: [{ index: 0, delta: { content: 'pending' }, finish_reason: null }] };
          const error = { error: { code: HttpStatusCode.TooManyRequests, type: 'rate_limit_error' } };
          const data = `: ping\rdata: ${JSON.stringify(partial)}\r\r\n`;
          const rejection = `data: ${JSON.stringify(error)}\n\n`;
          const frames = failure === 'partial' ? [data, rejection] : [rejection, data];

          const encoder = new TextEncoder();
          for (const frame of frames) {
            controller.enqueue(encoder.encode(frame));
          }

          controller.close();
        },
      });

      return new Response(stream, { headers });
    }

    return new Response(body, { headers });
  });
  const credentials = { type: 'static', apiKey: Redacted.make('fixture'), forwardMetadata: [] } as const;

  const selected = (() => {
    if (failure === 'sealed') {
      return {
        ...offer,
        contextWindowTokens: 100_000,
        listPrice: { ...offer, outputMicrosPerMillionTokens: 10_000_000 },
      };
    }

    if (failure === 'late-messages') {
      return { ...offer, protocol: 'anthropic-messages' as const };
    }

    return offer;
  })();

  const configuration = { model: { upstreamUrl: 'https://provider.invalid', offers: [selected], credentials } };

  return { ledger, usage, provider, configuration };
}

async function request(context: TestContext, failure: Failure | 'sealed') {
  const { ledger, usage, provider, configuration } = fixture(context, failure);
  const gate = createExecutionGate({
    acquire: async () => ({ epoch: execution.epoch, signal: context.signal }),
    epoch: async () => execution.epoch,
    async release() {
      if (failure === 'usage') {
        interrupted();
      }
    },
  });
  const accounting = managedModelAccounting({
    harness: () => harness,
    workspaceId: 'workspace',
    withControl: ledger.withControl,
  });
  const models = createManagedModels({
    journal: accounting.journal,
    configuration,
    workspaceId: 'workspace',
    withRequest: async (_id, signal, run) => {
      await gate.run(signal, async (active) => await run(async () => execution, active));
    },
    beginModelSpan: async () => ({ finish: async (): Promise<void> => undefined }),
    withControl: ledger.withControl,
  });
  const harness: Harness = await Harness.open(
    new MemoryStorage(),
    { registry: createRegistry(), models },
    BACKGROUND_CONTEXT,
  );
  context.after(() => harness.close(BACKGROUND_CONTEXT));

  const model = models.getModel('mechane', offer.id);

  assert.ok(model !== undefined);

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

  const expectedReceipt = { ...ledger.dispatches[0], upstreamUsage: usage, actualMicros: 7, listCostPicodollars: null };

  return { ...ledger, expectedReceipt, calls: provider.mock.calls.length, provider, result };
}

async function persistedGeneration(context: TestContext, state: ReceiptState | 'credential' | 'sealed-refused') {
  const { ledger, provider, configuration } = fixture(context, state);
  const directory = await mkdtemp(join(tmpdir(), 'managed-receipt-'));
  context.after(() => rm(directory, { recursive: true }));

  const localId = execution.sessionId;
  const scope = { workspaceId: 'workspace' };
  const receiptSaved = Deferred.makeUnsafe<void>();

  async function open(holdCompletion: boolean) {
    const storage = await openNodeSqliteStorage(join(directory, 'session.sqlite'));
    const accounting = managedModelAccounting({
      harness: () => harness,
      workspaceId: scope.workspaceId,
      withControl: ledger.withControl,
    });
    const models = sessionModels({
      journal: accounting.journal,
      harness: () => harness,
      options: {
        localId,
        configuration: { ...configuration, managedWeb: WEB_TOOLS_DISABLED },
        scope,
        withControl: ledger.withControl,
        wake: () => undefined,
      },
      dispatch: { isDispatchHeld: async () => false },
      identity: createExecutionGate({
        acquire: async () => ({ epoch: execution.epoch, signal: context.signal }),
        epoch: async () => execution.epoch,
        release: async () => undefined,
      }),
      beginModelSpan: async (_owner, _id, signal = context.signal) => ({
        async finish() {
          if (holdCompletion) {
            const closing = observeEvent({ source: signal, type: 'abort', stop: context.signal });
            Deferred.doneUnsafe(receiptSaved, Exit.void);
            await closing.observed;
          }
        },
      }),
    });
    const harness: Harness = await Harness.open(storage, { registry: createRegistry(), models }, BACKGROUND_CONTEXT);
    await accounting.recover();

    return harness;
  }

  const holdCompletion = state !== 'credential' && state !== 'sealed-refused';
  const warm = await open(holdCompletion);

  try {
    const root = await warm.root(BACKGROUND_CONTEXT, { agent: { model: { provider: 'mechane', modelId: offer.id } } });
    const { id, failedInputId } = await warm.commit(async (transaction) => {
      const slot = await transaction.doc(Slot);
      slot.owner = localId;
      await registerManagedPrimary(transaction, {
        ...execution,
        environmentId: 'fixture',
        creatorId: 'operator',
        agent: { id: 'agent', name: 'fixture', version: 1, model: offer.id },
        tools: [],
        system: '',
        initialEvents: [],
      });
      const session = await transaction.doc(Sessions, localId, null);
      Object.assign(session, {
        id: localId,
        publicSessionId: localId,
        threadId: execution.threadId,
        conversation: root.id,
        model: offer.id,
        runtimeMechId: execution.runtimeMechId,
        activation: execution.activationId,
        status: 'running',
      });
      const [event] = await acceptInputs({
        transaction,
        scope: { sessionId: localId },
        inputs: [{ type: 'user.message', content: [{ type: 'text', text: 'first' }] }],
      });
      assert.ok(event !== undefined);
      session.pendingHead += 1;
      session.activeEvent = event.id;
      await processManagedEvent(transaction, localId, event.id);
      session.submission = await root.submit(transaction, { type: 'input', content: 'first', requestId: event.id });

      return { id: session.submission, failedInputId: event.id };
    }, BACKGROUND_CONTEXT);

    if (!holdCompletion) {
      const submission = await warm.submission(id, BACKGROUND_CONTEXT);
      assert.ok(submission !== undefined);
      await submission.wait(BACKGROUND_CONTEXT);
    } else {
      await Effect.runPromise(Deferred.await(receiptSaved), { signal: context.signal });
    }

    async function receipt() {
      const [first] = ledger.dispatches;

      assert.ok(first !== undefined);

      return await ledger.receipts.getProviderAttempt(first);
    }

    if (state !== 'sealed-refused') {
      const recorded = await receipt();

      assert.equal(recorded?.state, state === 'settled' ? 'settled' : 'dispatched');
    }

    return {
      id,
      failedInputId,
      provider,
      releases: ledger.releases,
      receipt,
      reopen: () => {
        ledger.restoreSettlement();
        return open(false);
      },
    };
  } finally {
    await warm.close(BACKGROUND_CONTEXT);
  }
}

for (const [state, expectedState, expectedMicros] of [
  ['dispatched', 'dispatched', null],
  ['settled', 'settled', 7],
  ['pending', 'settled', 7],
] as const) {
  void test(
    `a reopened ${state} generation cannot resend or block the next turn`,
    { timeout: 5000 },
    async (context) => {
      const { id, provider, receipt, releases, reopen } = await persistedGeneration(context, state);
      const cold = await reopen();
      try {
        const restored = await cold.submission(id, BACKGROUND_CONTEXT);
        assert.ok(restored !== undefined);
        const outcome = await restored.wait(BACKGROUND_CONTEXT);
        assert.equal(provider.mock.calls.length, 1);
        assert.deepEqual(releases, []);
        const recovered = await receipt();
        assert.equal(recovered?.state, expectedState);
        assert.equal(recovered.actualMicros, expectedMicros);
        assert.equal(outcome.status, 'unanswered');
        const conversation = await cold.root(BACKGROUND_CONTEXT);
        const next = await conversation.submit({ type: 'input', content: 'next' }, BACKGROUND_CONTEXT);
        const answer = await next.wait(BACKGROUND_CONTEXT);
        assert.equal(answer.status, 'done');
        assert.equal(provider.mock.calls.length, 2);
      } finally {
        await cold.close(BACKGROUND_CONTEXT);
      }
    },
  );
}

async function settleDispatchedRequest(
  cold: Harness,
  id: SubmissionId,
  isBudgetReached: boolean,
  workerResult?: 'completed' | 'lost',
) {
  const receipt = await cold.submission(id, BACKGROUND_CONTEXT);
  assert.ok(receipt !== undefined);
  const outcome = await receipt.wait(BACKGROUND_CONTEXT);
  assert.equal(outcome.status, 'unanswered');
  if (workerResult !== undefined) {
    await recordWorkerResult(cold, workerResult === 'lost');
  }

  const conversation = await cold.root(BACKGROUND_CONTEXT);

  await cold.commit(async (transaction) => {
    const settled = await settleManagedSubmission(transaction, id, {
      sessionId: execution.sessionId,
      conversation,
      boundary: { settled: id, revision: 0 },
      isBudgetReached,
    });
    assert.ok(settled);
  }, BACKGROUND_CONTEXT);
}

async function recordWorkerResult(harness: Harness, isWorkerRecovery: boolean) {
  const sessionId = execution.sessionId;

  await harness.commit(async (transaction) => {
    const use = await appendManagedEvent(transaction, { sessionId }, { type: 'agent.tool_use' });
    const session = await transaction.doc(Sessions, sessionId, null);
    session.waiting = use.id;
    const call = await transaction.doc(CallReceipts, JSON.stringify([sessionId, use.id]), null);
    call.eventId = use.id;
    call.nativeKind = 'worker';
    await acceptInputs({
      transaction,
      scope: { sessionId, isWorkerRecovery },
      inputs: [{ type: 'user.tool_result', tool_use_id: use.id, is_error: isWorkerRecovery }],
    });
  }, BACKGROUND_CONTEXT);
}

async function stopReason(harness: Harness) {
  const view = createManagedSessionView({
    harness,
    workspaceId: 'workspace',
    withControl: unexpected,
    flushUsage: async () => undefined,
  });
  const session = await view.read({ sessionId: execution.sessionId });

  return session.stop_reason;
}

void test('a failed paid input admits one new message across restarts', { timeout: 5000 }, async (context) => {
  const { id, failedInputId, provider, reopen } = await persistedGeneration(context, 'dispatched');
  const sessionId = execution.sessionId;
  const scope = { sessionId, failedInputId };
  const events = preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text: 'resume' }] }]);
  const conflict = { status: HttpStatusCode.Conflict };

  async function admitAfterFailure() {
    const cold = await reopen();
    try {
      await settleDispatchedRequest(cold, id, false, 'completed');
      assert.deepEqual(await stopReason(cold), { type: 'retries_exhausted', can_resume_failed_input: true });
      await assert.rejects(
        cold.commit(
          (tx) => acceptInputs({ transaction: tx, scope: { ...scope, isBudgetReached: true }, inputs: events }),
          BACKGROUND_CONTEXT,
        ),
        conflict,
      );
      await assert.rejects(
        cold.commit(
          (tx) => acceptInputs({ transaction: tx, scope: { ...scope, failedInputId: 'another' }, inputs: events }),
          BACKGROUND_CONTEXT,
        ),
        conflict,
      );

      return await cold.commit((tx) => acceptInputs({ transaction: tx, scope, inputs: events }), BACKGROUND_CONTEXT);
    } finally {
      await cold.close(BACKGROUND_CONTEXT);
    }
  }

  const accepted = await admitAfterFailure();
  assert.equal(accepted.length, 1);
  assert.notEqual(accepted[0]?.id, failedInputId);

  const restored = await reopen();
  try {
    const replay = await restored.commit(
      (tx) => acceptInputs({ transaction: tx, scope, inputs: events }),
      BACKGROUND_CONTEXT,
    );
    assert.deepEqual(replay, accepted);
    const changed = preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text: 'other' }] }]);
    await assert.rejects(
      restored.commit((tx) => acceptInputs({ transaction: tx, scope, inputs: changed }), BACKGROUND_CONTEXT),
      conflict,
    );
    const session = await restored.snapshot(Sessions, sessionId, BACKGROUND_CONTEXT);
    assert.ok(session !== undefined);
    assert.equal(session.pendingTail - session.pendingHead, 1);
    assert.equal(provider.mock.calls.length, 1);
  } finally {
    await restored.close(BACKGROUND_CONTEXT);
  }
});

void test(
  'a sealed refusal below the observed cap cannot submit a continuation',
  { timeout: 5000 },
  async (context) => {
    const { id, provider, reopen } = await persistedGeneration(context, 'sealed-refused');
    const cold = await reopen();

    try {
      await settleDispatchedRequest(cold, id, false);

      const session = await cold.snapshot(Sessions, execution.sessionId, BACKGROUND_CONTEXT);

      assert.equal(session?.submission, null);
      assert.deepEqual(await stopReason(cold), { type: 'retries_exhausted' });
      assert.equal(provider.mock.calls.length, 0);
    } finally {
      await cold.close(BACKGROUND_CONTEXT);
    }
  },
);

void test('a rejected credential cannot authorize another model turn', { timeout: 5000 }, async (context) => {
  const { id, failedInputId, reopen } = await persistedGeneration(context, 'credential');
  const cold = await reopen();

  try {
    await settleDispatchedRequest(cold, id, false);
    assert.deepEqual(await stopReason(cold), { type: 'retries_exhausted' });
    const inputs = preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text: 'resume' }] }]);
    const scope = { sessionId: execution.sessionId, failedInputId };
    await assert.rejects(
      cold.commit((transaction) => acceptInputs({ transaction, scope, inputs }), BACKGROUND_CONTEXT),
      { status: HttpStatusCode.Conflict },
    );
  } finally {
    await cold.close(BACKGROUND_CONTEXT);
  }
});

void test('a lost worker effect prevents a new turn after model failure', { timeout: 5000 }, async (context) => {
  const { id, failedInputId, reopen } = await persistedGeneration(context, 'dispatched');
  const sessionId = execution.sessionId;
  const cold = await reopen();

  try {
    await settleDispatchedRequest(cold, id, false, 'lost');
    const events = preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text: 'resume' }] }]);
    await assert.rejects(
      cold.commit(
        (tx) => acceptInputs({ transaction: tx, scope: { sessionId, failedInputId }, inputs: events }),
        BACKGROUND_CONTEXT,
      ),
      { status: HttpStatusCode.Conflict },
    );
  } finally {
    await cold.close(BACKGROUND_CONTEXT);
  }
});

void test('removing the budget cannot requeue a request with unknown usage', { timeout: 5000 }, async (context) => {
  const { id, reopen } = await persistedGeneration(context, 'dispatched');
  const cold = await reopen();

  try {
    await settleDispatchedRequest(cold, id, true);
    await cold.commit((transaction) => resumeManagedBudget(transaction, execution.sessionId), BACKGROUND_CONTEXT);
    const ready = await cold.commit(choose, BACKGROUND_CONTEXT);
    assert.equal(ready, null);
  } finally {
    await cold.close(BACKGROUND_CONTEXT);
  }
});

for (const phase of ['late-progress', 'late-messages'] as const) {
  void test(`late progress cannot erase a confirmed charge (${phase})`, { timeout: 5000 }, async (context) => {
    const { writes } = await request(context, phase);

    assert.equal(writes.length, 1);
    assert.equal(writes[0]?.actualMicros, 7);
    assert.equal(writes[0].upstreamUsage['prompt_tokens'], 3);
    assert.equal(writes[0].upstreamUsage['completion_tokens'], 2);
  });
}

void test('a sealed run funds the output limit sent at list price', { timeout: 5000 }, async (context) => {
  const { provider, result, dispatches, receipts, writes } = await request(context, 'sealed');
  const dispatch = dispatches[0];

  assert.equal(result.stopReason, 'stop');
  assert.ok(dispatch !== undefined);

  const receipt = await receipts.getProviderAttempt(dispatch);
  const body = provider.mock.calls[0]?.arguments[1]?.body;

  const limits = Schema.Struct({
    max_tokens: Schema.optionalKey(Schema.Int),
    max_completion_tokens: Schema.optionalKey(Schema.Int),
  });

  assert.ok(typeof body === 'string');

  const requestBody = Schema.decodeUnknownSync(Schema.fromJsonString(limits))(body);
  const output = requestBody.max_tokens ?? requestBody.max_completion_tokens;

  assert.ok(output !== undefined && output > 0);
  assert.ok(receipt && receipt.reservedMicros <= sealedMicros && receipt.reservedMicros >= output * 10 + 3);
  assert.equal(writes[0]?.listCostPicodollars, '23000000');
});

void test('lost usage acknowledgements never repeat a paid completion', { timeout: 5000 }, async (context) => {
  const { calls, result, writes, expectedReceipt } = await request(context, 'usage');

  assert.equal(calls, 1);
  assert.equal(result.stopReason, 'error');
  assert.deepEqual(writes, [expectedReceipt, expectedReceipt]);
});

void test('a lost reservation acknowledgement funds exactly one completion', { timeout: 5000 }, async (context) => {
  const { reservations, dispatches, calls, writes, expectedReceipt, releases, result } = await request(
    context,
    'reserve-once',
  );

  assert.deepEqual(reservations, [reservations[0], reservations[0]]);
  assert.deepEqual(dispatches, [reservations[0]]);
  assert.equal(calls, 1);
  assert.equal(result.stopReason, 'stop');
  assert.deepEqual(writes, [expectedReceipt]);
  assert.deepEqual(releases, []);
});

void test('unconfirmed reservations return the unused allowance', { timeout: 5000 }, async (context) => {
  const { reservations, calls, releases } = await request(context, 'reserve-locked');

  assert.deepEqual(reservations, [reservations[0], reservations[0]]);
  assert.equal(calls, 0);
  assert.deepEqual(releases, [{ kind: 'unused', identity: reservations[0] }]);
});

void test('a lost dispatch acknowledgement releases the unsent request', { timeout: 5000 }, async (context) => {
  const { dispatches, calls, releases } = await request(context, 'mark');

  assert.equal(dispatches.length, 1);
  assert.equal(calls, 0);
  assert.deepEqual(releases, [{ kind: 'unsent', identity: dispatches[0] }]);
});

void test('an existing dispatch is neither repeated nor released', { timeout: 5000 }, async (context) => {
  const { dispatches, calls, releases } = await request(context, 'duplicate');

  assert.equal(dispatches.length, 1);
  assert.equal(calls, 0);
  assert.deepEqual(releases, []);
});

for (const phase of uncertainResponses) {
  void test(
    `an uncertain provider response (${phase}) cannot repeat or refund a possible charge`,
    { timeout: 5000 },
    async (context) => {
      const { dispatches, calls, unconfirmed, releases, result } = await request(context, phase);

      assert.equal(isContextOverflow(result, offer.contextWindowTokens), false);

      assert.equal(calls, 1);
      assert.equal(dispatches.length, calls);
      assert.deepEqual(unconfirmed, dispatches);
      assert.deepEqual(releases, []);
    },
  );
}
