import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { createRegistry, createSession, Harness, MemoryStorage } from '@earendil-works/pi-durable';
import { HttpStatusCode } from '@mechane/records';
import { Deferred, Effect, Exit, Option, Schema } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveRuntimeEnvironment } from '../src/config.ts';
import { acceptInputs, preflightManagedEvents } from '../src/managed/admission.ts';
import { CallSnapshot } from '../src/managed/call-diagnostic-protocol.ts';
import { inspectManagedCalls } from '../src/managed/call-diagnostics.ts';
import { exoWakeEventId } from '../src/managed/event-log/exo-wake.ts';
import { listManagedEvents } from '../src/managed/event-log/read.ts';
import { appendManagedEvent } from '../src/managed/event-log/write.ts';
import { claimWakeCommand } from '../src/managed/exo-command.ts';
import { transition } from '../src/managed/lifecycle.ts';
import { recoverLocalWorkerLease } from '../src/managed/local-worker-loss.ts';
import { prepareProgramTool } from '../src/managed/program-tool.ts';
import {
  ActiveNativeSessions,
  CallReceipts,
  choose,
  enqueue,
  inputKey,
  Sessions,
  Slot,
  ThreadInputs,
} from '../src/managed/scheduler.ts';
import { registerManagedChild, registerManagedPrimary } from '../src/managed/thread-registration.ts';
import { finishManagedTurn } from '../src/managed/turn-settlement.ts';
import { managedUsageProjector, queueSessionUsage, queueThreadUsage } from '../src/managed/usage-projection.ts';
import { admitWorkerExposure } from '../src/managed/worker-exposure.ts';

const TEST_TIMEOUT_MS = 5000;
const SESSION_ID = 'sesn_admission_test';
const THREAD_ID = 'sthr_admission_test';
const TOOL_EVENT_ID = 'sevt_tool_wait_01';
const MODEL_ID = 'claude-haiku-5-5';
const WORKSPACE_ID = 'ws_usage_test';
const EXPECTED_QUEUED_PAIR = 2;
const EXPECTED_RECEIPT_COUNT = 3;

type CallSetup = { readonly nativeKind: string; readonly stage: 'approval' | 'result' | 'complete' };

function primarySessionOpen() {
  return {
    sessionId: SESSION_ID,
    threadId: THREAD_ID,
    runtimeMechId: 'mech_1',
    environmentId: 'env_1',
    agent: { id: 'agent_1', name: 'test-agent', version: 1, model: { id: MODEL_ID }, tools: [], mcp_servers: [] },
    creatorId: 'principal_1',
    model: MODEL_ID,
    system: '',
    tools: [],
    initialEvents: [],
  };
}

async function openWaitingSession({ nativeKind, stage }: CallSetup) {
  const session = createSession(new MemoryStorage());

  await session.commit(async (transaction) => {
    const conversation = await transaction.createConversation({ ownership: { kind: 'ownerless' } });

    await registerManagedPrimary(transaction, primarySessionOpen());

    const state = await transaction.doc(Sessions, SESSION_ID, null);

    Object.assign(state, {
      id: SESSION_ID,
      publicSessionId: SESSION_ID,
      threadId: THREAD_ID,
      conversation: conversation.id,
      runtimeMechId: 'mech_1',
      environmentId: 'env_1',
      model: MODEL_ID,
      activeEvent: 'sevt_active_turn_01',
      waiting: TOOL_EVENT_ID,
      status: 'running',
    });

    const receipt = await transaction.doc(CallReceipts, JSON.stringify([SESSION_ID, TOOL_EVENT_ID]), null);

    Object.assign(receipt, { eventId: TOOL_EVENT_ID, nativeId: 'native_tool_01', nativeKind, stage, resultId: '' });

    if (stage === 'approval' || nativeKind === 'custom') {
      await transition(transaction, {
        sessionId: SESSION_ID,
        status: 'idle',
        reason: { type: 'requires_action', event_ids: [TOOL_EVENT_ID] },
      });
    } else {
      await transition(transaction, { sessionId: SESSION_ID, status: 'running' });
    }
  }, BACKGROUND_CONTEXT);

  return session;
}

function userMessage(text: string) {
  return preflightManagedEvents([{ type: 'user.message', content: [{ type: 'text', text }] }]);
}

function systemMessage(text: string) {
  return preflightManagedEvents([{ type: 'system.message', content: [{ type: 'text', text }] }]);
}

void test(
  'a worker retry must match the accepted lease and complete result after the turn ends',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const session = await openWaitingSession({ nativeKind: 'worker', stage: 'result' });
    const sessionId = SESSION_ID;
    const use = await session.commit(async (transaction) => {
      const event = await appendManagedEvent(
        transaction,
        { sessionId },
        { type: 'agent.tool_use', evaluated_permission: 'allow' },
      );
      const state = await transaction.doc(Sessions, sessionId, null);
      state.waiting = event.id;
      const call = await transaction.doc(CallReceipts, JSON.stringify([sessionId, event.id]), null);
      call.eventId = event.id;
      call.nativeKind = 'worker';

      return event;
    }, BACKGROUND_CONTEXT);
    const first = { sessionId, leaseId: crypto.randomUUID() };
    const other = { sessionId, leaseId: crypto.randomUUID() };

    await admitWorkerExposure(session, first, [use]);
    await admitWorkerExposure(session, other, [use]);

    const result = {
      type: 'user.tool_result',
      tool_use_id: use.id,
      is_error: false,
      content: [{ type: 'text', text: 'saved' }],
    };

    async function send(workerLeaseId: string, event: typeof result) {
      const events = preflightManagedEvents([event]);

      return await session.commit(
        (transaction) => acceptInputs({ transaction, scope: { sessionId, workerLeaseId }, inputs: events }),
        BACKGROUND_CONTEXT,
      );
    }

    const accepted = await send(first.leaseId, result);

    await session.commit((transaction) => finishManagedTurn(transaction, sessionId), BACKGROUND_CONTEXT);
    assert.deepEqual(await send(first.leaseId, result), accepted);
    await assert.rejects(send(other.leaseId, result), { status: HttpStatusCode.Conflict });
    await assert.rejects(send(first.leaseId, { ...result, is_error: true }), { status: HttpStatusCode.Conflict });
    await assert.rejects(send(first.leaseId, { ...result, content: [{ type: 'text', text: 'changed' }] }), {
      status: HttpStatusCode.Conflict,
    });
  },
);

void test(
  'user.message queues during in-flight worker and mcp tool calls and drains when the turn settles',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    for (const nativeKind of ['worker', 'mcp']) {
      const session = await openWaitingSession({ nativeKind, stage: 'result' });

      const admitted = await session.commit(
        async (transaction) =>
          await acceptInputs({
            transaction,
            scope: { sessionId: SESSION_ID },
            inputs: userMessage(`follow up during ${nativeKind}`),
          }),
        BACKGROUND_CONTEXT,
      );

      assert.equal(admitted.length, 1);

      const firstAdmitted = admitted[0];

      assert.ok(firstAdmitted !== undefined);
      assert.equal(firstAdmitted.type, 'user.message');
      assert.equal(firstAdmitted.processed_at, null);

      const whileWaiting = await session.commit(async (transaction) => {
        const state = await transaction.doc(Sessions, SESSION_ID, null);
        const queued = await transaction.doc(ThreadInputs, inputKey(SESSION_ID, 0), null);
        const slot = await transaction.doc(Slot);

        return {
          status: state.status,
          waiting: state.waiting,
          pendingHead: state.pendingHead,
          pendingTail: state.pendingTail,
          queuedEventId: queued.eventId,
          slotOwner: slot.owner,
          isReady: state.isReady,
        };
      }, BACKGROUND_CONTEXT);

      assert.equal(whileWaiting.status, 'running');
      assert.equal(whileWaiting.waiting, TOOL_EVENT_ID);
      assert.equal(whileWaiting.pendingHead, 0);
      assert.equal(whileWaiting.pendingTail, 1);
      assert.equal(whileWaiting.queuedEventId, firstAdmitted.id);
      assert.equal(whileWaiting.slotOwner, null);
      assert.equal(whileWaiting.isReady, false);

      const drained = await session.commit(async (transaction) => {
        await finishManagedTurn(transaction, SESSION_ID);

        const state = await transaction.doc(Sessions, SESSION_ID, null);
        const chosen = await choose(transaction);

        return { status: state.status, waiting: state.waiting, chosen };
      }, BACKGROUND_CONTEXT);

      assert.equal(drained.status, 'running');
      assert.equal(drained.waiting, null);
      assert.equal(drained.chosen, SESSION_ID);
    }
  },
);

void test(
  'user.message still rejects with HTTP 400 during custom tool calls and approval waits',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const cases: ReadonlyArray<CallSetup> = [
      { nativeKind: 'custom', stage: 'result' },
      { nativeKind: 'worker', stage: 'approval' },
      { nativeKind: 'mcp', stage: 'approval' },
      { nativeKind: 'custom', stage: 'approval' },
    ];

    for (const callCase of cases) {
      const session = await openWaitingSession(callCase);

      await assert.rejects(
        session.commit(
          async (transaction) =>
            await acceptInputs({ transaction, scope: { sessionId: SESSION_ID }, inputs: userMessage('should reject') }),
          BACKGROUND_CONTEXT,
        ),
        { status: HttpStatusCode.BadRequest, message: 'Resolve the outstanding tool call before sending a message' },
      );
    }
  },
);

void test(
  'system.message queues behind a queued user.message while a runtime tool call is in flight',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const queuedSession = await openWaitingSession({ nativeKind: 'worker', stage: 'result' });

    const batch = preflightManagedEvents([
      { type: 'user.message', content: [{ type: 'text', text: 'queued user prompt' }] },
      { type: 'system.message', content: [{ type: 'text', text: 'instruction after user prompt' }] },
    ]);

    const admitted = await queuedSession.commit(
      async (transaction) => await acceptInputs({ transaction, scope: { sessionId: SESSION_ID }, inputs: batch }),
      BACKGROUND_CONTEXT,
    );

    assert.equal(admitted.length, EXPECTED_QUEUED_PAIR);

    const firstBatchEvent = admitted[0];
    const secondBatchEvent = admitted[1];

    assert.ok(firstBatchEvent !== undefined && secondBatchEvent !== undefined);
    assert.equal(firstBatchEvent.processed_at, null);
    assert.equal(secondBatchEvent.processed_at, null);

    const queue = await queuedSession.commit(async (transaction) => {
      const state = await transaction.doc(Sessions, SESSION_ID, null);
      const first = await transaction.doc(ThreadInputs, inputKey(SESSION_ID, 0), null);
      const second = await transaction.doc(ThreadInputs, inputKey(SESSION_ID, 1), null);

      return { pendingTail: state.pendingTail, first: first.eventId, second: second.eventId };
    }, BACKGROUND_CONTEXT);

    assert.equal(queue.pendingTail, EXPECTED_QUEUED_PAIR);
    assert.equal(queue.first, firstBatchEvent.id);
    assert.equal(queue.second, secondBatchEvent.id);

    const emptyQueueSession = await openWaitingSession({ nativeKind: 'worker', stage: 'result' });

    const immediate = await emptyQueueSession.commit(
      async (transaction) =>
        await acceptInputs({
          transaction,
          scope: { sessionId: SESSION_ID },
          inputs: systemMessage('immediate update'),
        }),
      BACKGROUND_CONTEXT,
    );

    assert.equal(immediate.length, 1);
    assert.notEqual(immediate[0]?.processed_at, null);
  },
);

void test(
  'resolveRuntimeEnvironment fetches secrets in parallel, caches per binding, and isolates fresh bindings',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const started: Array<string> = [];
    const barrier = Deferred.makeUnsafe<void>();

    function makeBarrierBinding(name: string, secret: string) {
      const state = { calls: 0 };

      return {
        state,
        binding: {
          get: async (): Promise<string> => {
            state.calls += 1;

            started.push(name);

            if (started.length === EXPECTED_QUEUED_PAIR) {
              Deferred.doneUnsafe(barrier, Exit.void);
            }

            await Effect.runPromise(Deferred.await(barrier));

            return secret;
          },
        },
      };
    }

    const first = makeBarrierBinding('db', 'postgres://first');
    const second = makeBarrierBinding('key', 'secret-upstream-key');

    const environment = { MECHANE_DATABASE_URL: first.binding, MECHANE_MODEL_UPSTREAM_KEY: second.binding };

    const resolvedOnce = await resolveRuntimeEnvironment({ environment });

    assert.deepEqual(resolvedOnce, {
      MECHANE_DATABASE_URL: 'postgres://first',
      MECHANE_MODEL_UPSTREAM_KEY: 'secret-upstream-key',
    });
    assert.equal(first.state.calls, 1);
    assert.equal(second.state.calls, 1);

    const resolvedTwice = await resolveRuntimeEnvironment({ environment });

    assert.deepEqual(resolvedTwice, {
      MECHANE_DATABASE_URL: 'postgres://first',
      MECHANE_MODEL_UPSTREAM_KEY: 'secret-upstream-key',
    });
    assert.equal(first.state.calls, 1);
    assert.equal(second.state.calls, 1);

    const freshState = { calls: 0 };

    const fresh = await resolveRuntimeEnvironment({
      environment: {
        MECHANE_DATABASE_URL: {
          get: async (): Promise<string> => {
            freshState.calls += 1;

            return 'postgres://fresh';
          },
        },
      },
    });

    assert.deepEqual(fresh, { MECHANE_DATABASE_URL: 'postgres://fresh' });
    assert.equal(freshState.calls, 1);

    const flakyState = { calls: 0 };

    const flakyBinding = {
      get: async (): Promise<string> => {
        flakyState.calls += 1;

        if (flakyState.calls === 1) {
          throw new Error('transient secrets store failure');
        }

        return 'recovered-secret';
      },
    };

    await assert.rejects(resolveRuntimeEnvironment({ environment: { MECHANE_SERVER_API_KEY: flakyBinding } }), {
      message: 'transient secrets store failure',
    });

    const recovered = await resolveRuntimeEnvironment({ environment: { MECHANE_SERVER_API_KEY: flakyBinding } });

    assert.deepEqual(recovered, { MECHANE_SERVER_API_KEY: 'recovered-secret' });
    assert.equal(flakyState.calls, EXPECTED_QUEUED_PAIR);
  },
);

void test(
  'managedUsageProjector batches all pending receipts into one control store connection in causal order',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const session = createSession(new MemoryStorage());

    await session.commit(async (transaction) => {
      await registerManagedPrimary(transaction, primarySessionOpen());

      const baseMs = Date.now();

      await queueThreadUsage(
        transaction,
        { localId: SESSION_ID, sessionId: SESSION_ID, threadId: THREAD_ID, at: baseMs },
        true,
      );
      await queueThreadUsage(transaction, {
        localId: SESSION_ID,
        sessionId: SESSION_ID,
        threadId: THREAD_ID,
        at: baseMs + 1,
      });
      await queueSessionUsage(transaction, SESSION_ID);
    }, BACKGROUND_CONTEXT);

    const operations: Array<string> = [];
    const connections = { opened: 0 };

    const isReached = false;

    const usageSnapshot = {
      budget: null,
      reached: isReached,
      threadActiveSeconds: 1,
      usage: {
        input_tokens: 0,
        output_tokens: 0,
        cache_read_input_tokens: 0,
        cache_creation: { ephemeral_1h_input_tokens: 0, ephemeral_5m_input_tokens: 0 },
        server_tool_use: { web_search_requests: 0, web_fetch_requests: 0 },
        active_seconds: 1,
        list_cost: { amount: '0', currency: 'USD' as const },
      },
    };

    const flush = managedUsageProjector({
      harness: session,
      workspaceId: WORKSPACE_ID,
      withControl: async (operation) => {
        connections.opened += 1;

        const fakeStore = {
          recordManagedThreadActivity: async () => {
            operations.push('activity');
          },
          getManagedSessionUsage: async (scope: { readonly threadId?: string }) => {
            const label = Option.fromNullishOr(scope.threadId).pipe(
              Option.match({ onNone: () => 'session', onSome: () => 'thread' }),
            );

            operations.push(label);

            return usageSnapshot;
          },
        };

        return await operation(fakeStore);
      },
    });

    await flush(SESSION_ID);

    assert.equal(connections.opened, 1);
    assert.equal(operations.length, EXPECTED_RECEIPT_COUNT);
    assert.ok(operations.includes('activity'));
    assert.ok(operations.includes('thread'));
    assert.ok(operations.includes('session'));

    await flush(SESSION_ID);

    assert.equal(connections.opened, 1);
  },
);

async function openIdleSession(storage = new MemoryStorage()) {
  const session = createSession(storage);

  await session.commit(async (transaction) => {
    await registerManagedPrimary(transaction, primarySessionOpen());

    const state = await transaction.doc(Sessions, SESSION_ID, null);
    state.id = SESSION_ID;
    state.publicSessionId = SESSION_ID;
    state.threadId = THREAD_ID;
    state.status = 'idle';
  }, BACKGROUND_CONTEXT);

  return session;
}

void test('a routine retries the same session event after an ambiguous admission, and a busy session keeps the next wake pending', async () => {
  const session = await openIdleSession();

  const routineId = crypto.randomUUID();
  const occurrenceId = crypto.randomUUID();

  async function send(id: string) {
    return await session.commit(
      (transaction) =>
        acceptInputs({
          transaction,
          scope: { sessionId: SESSION_ID, routine: { routineId, occurrenceId: id } },
          inputs: userMessage(`Inspect source ${id}`),
        }),
      BACKGROUND_CONTEXT,
    );
  }

  const first = await send(occurrenceId);

  assert.equal(first.length, 1);
  assert.deepEqual(await send(occurrenceId), first);
  assert.deepEqual(await send(crypto.randomUUID()), []);

  const queued = await session.commit(async (transaction) => {
    const state = await transaction.doc(Sessions, SESSION_ID, null);

    return state.pendingTail - state.pendingHead;
  }, BACKGROUND_CONTEXT);

  assert.equal(queued, 1);
});

void test(
  'an exo wake defers new work while busy and returns the accepted event for a replay',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const session = await openIdleSession();
    const grantId = crypto.randomUUID();
    const occurrenceId = crypto.randomUUID();
    const initial = {
      sessionId: SESSION_ID,
      exoWake: { grantId, occurrenceId, runId: crypto.randomUUID(), credentialRevision: grantId, commandDigest: null },
    };
    const next = { sessionId: SESSION_ID, exoWake: { ...initial.exoWake, occurrenceId: crypto.randomUUID() } };
    const events = userMessage('An exo Work run is ready.');

    const first = await session.commit(
      (transaction) => acceptInputs({ transaction, scope: initial, inputs: events }),
      BACKGROUND_CONTEXT,
    );

    const waiting = await session.commit(
      (transaction) => acceptInputs({ transaction, scope: next, inputs: events }),
      BACKGROUND_CONTEXT,
    );

    const replay = await session.commit(
      (transaction) => acceptInputs({ transaction, scope: initial, inputs: userMessage('An updated instruction.') }),
      BACKGROUND_CONTEXT,
    );

    assert.equal(first.length, 1);
    assert.deepEqual(waiting, []);
    assert.deepEqual(replay, first);
  },
);

function directTarget() {
  const command = {
    runId: crypto.randomUUID(),
    occurrenceId: crypto.randomUUID(),
    grantId: crypto.randomUUID(),
    commandDigest: 'sha256:' + 'a'.repeat(64),
  };
  const exoWake = { ...command, credentialRevision: crypto.randomUUID() };

  return { command, target: { sessionId: SESSION_ID, exoWake } };
}

async function dedicateSession(session: ReturnType<typeof createSession>) {
  await session.commit(async (transaction) => {
    const state = await transaction.doc(Sessions, SESSION_ID, null);
    state.tools = JSON.stringify([
      {
        type: 'agent_toolset_20260401',
        default_config: { enabled: false },
        configs: [{ name: 'bash', enabled: true }],
      },
    ]);
  }, BACKGROUND_CONTEXT);
}

void test(
  'program authoring requires a direct owner message in a dedicated session',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const { target } = directTarget();
    const owner = { sessionId: SESSION_ID, senderId: 'principal_1' };
    const wake = { ...owner, exoWake: { ...target.exoWake, commandDigest: null } };

    async function offered(scope: typeof owner | typeof wake, hasBash = false) {
      const storage = new MemoryStorage();
      const session = await openIdleSession(storage);

      if (hasBash) {
        await dedicateSession(session);
      }

      const inputs = userMessage('Update the forecast program.');

      await session.commit((transaction) => acceptInputs({ transaction, scope, inputs }), BACKGROUND_CONTEXT);

      const harness = await Harness.open(
        storage,
        { registry: createRegistry(), models: createModels() },
        BACKGROUND_CONTEXT,
      );
      try {
        const state = await harness.snapshot(Sessions, SESSION_ID, BACKGROUND_CONTEXT);
        assert.ok(state);
        const tool = await prepareProgramTool({
          owner: {
            harness,
            scope: { workspaceId: WORKSPACE_ID, agentId: 'agent_1' },
            withControl: async () => assert.fail(),
            authorProgram: async ({ principalId }) => {
              if (principalId !== owner.senderId) return null;

              return {
                name: 'program',
                description: 'Edit',
                parameters: { type: 'object' },
                run: async () => assert.fail(),
              };
            },
            withDispatchAdmission: async () => assert.fail(),
            exclusive: async () => assert.fail(),
            wake: () => assert.fail(),
          },
          state,
        });

        return tool !== null;
      } finally {
        await harness.close(BACKGROUND_CONTEXT);
      }
    }

    assert.equal(await offered(owner), true);
    assert.equal(await offered(wake), false);
    assert.equal(await offered(owner, true), false);
  },
);

void test('a direct wake survives restart without a model turn', { timeout: TEST_TIMEOUT_MS }, async () => {
  const storage = new MemoryStorage();
  const session = await openIdleSession(storage);
  const { target, command } = directTarget();
  const { sessionId, exoWake } = target;
  const worker = { sessionId, leaseId: crypto.randomUUID() };

  async function admit() {
    return await session.commit(
      (transaction) => acceptInputs({ transaction, scope: target, inputs: [] }),
      BACKGROUND_CONTEXT,
    );
  }

  await assert.rejects(admit(), /pre-approved Bash/u);

  await dedicateSession(session);

  await assert.rejects(
    session.commit(
      (transaction) => acceptInputs({ transaction, scope: { ...target, isBudgetReached: true }, inputs: [] }),
      BACKGROUND_CONTEXT,
    ),
    /cannot accept/u,
  );
  const admitted = await admit();
  const [event] = admitted;
  assert.ok(event);
  assert.equal(event.type, 'agent.tool_use');
  assert.deepEqual(event['input'], { command: 'mechane-exo' });
  assert.equal(event.id, await exoWakeEventId({ sessionId, occurrenceId: command.occurrenceId }));
  assert.ok(!JSON.stringify(admitted).includes(command.runId));

  const cold = createSession(storage);
  const claim = { ...worker, toolUseId: event.id };
  async function dispatch() {
    return await cold.commit((transaction) => claimWakeCommand(transaction, claim), BACKGROUND_CONTEXT);
  }

  await assert.rejects(dispatch(), /not exposed/u);
  await admitWorkerExposure(cold, worker, admitted);
  assert.deepEqual(await dispatch(), command);
  await assert.rejects(dispatch(), /No pending wake/u);

  const result = preflightManagedEvents([
    { type: 'user.tool_result', tool_use_id: event.id, content: [{ type: 'text', text: 'Command completed' }] },
  ]);
  await assert.rejects(
    cold.commit(
      (transaction) => acceptInputs({ transaction, scope: { sessionId }, inputs: result }),
      BACKGROUND_CONTEXT,
    ),
    /installed worker/u,
  );
  await cold.commit(
    (transaction) => acceptInputs({ transaction, scope: { sessionId, workerLeaseId: worker.leaseId }, inputs: result }),
    BACKGROUND_CONTEXT,
  );

  const renewed = { ...target, exoWake: { ...exoWake, credentialRevision: crypto.randomUUID() } };
  const replay = await cold.commit(
    (transaction) => acceptInputs({ transaction, scope: renewed, inputs: [] }),
    BACKGROUND_CONTEXT,
  );
  assert.deepEqual(replay, admitted);

  const next = { sessionId, exoWake: { ...exoWake, occurrenceId: crypto.randomUUID() } };
  const commands = await cold.commit(
    (transaction) => acceptInputs({ transaction, scope: next, inputs: [] }),
    BACKGROUND_CONTEXT,
  );
  const conflict = preflightManagedEvents([{ type: 'user.tool_result', tool_use_id: event.id, is_error: true }]);
  await assert.rejects(
    cold.commit(
      (transaction) =>
        acceptInputs({ transaction, scope: { sessionId, workerLeaseId: worker.leaseId }, inputs: conflict }),
      BACKGROUND_CONTEXT,
    ),
    { status: HttpStatusCode.Conflict },
  );
  const [pending] = commands;
  assert.ok(pending);
  await admitWorkerExposure(cold, worker, commands);
  const interrupt = preflightManagedEvents([{ type: 'user.interrupt' }]);
  await cold.commit(
    (transaction) => acceptInputs({ transaction, scope: { sessionId }, inputs: interrupt }),
    BACKGROUND_CONTEXT,
  );
  await assert.rejects(
    cold.commit(
      (transaction) => claimWakeCommand(transaction, { ...worker, toolUseId: pending.id }),
      BACKGROUND_CONTEXT,
    ),
    /No pending wake/u,
  );
  const interrupted = await listManagedEvents(cold, { sessionId, afterId: pending.id, types: ['user.tool_result'] });
  assert.equal(interrupted.data[0]?.['tool_use_id'], pending.id);
  assert.equal(interrupted.data[0]?.['is_error'], true);
  assert.deepEqual(
    await cold.commit((transaction) => acceptInputs({ transaction, scope: next, inputs: [] }), BACKGROUND_CONTEXT),
    commands,
  );

  await cold.commit(async (transaction) => {
    const state = await transaction.doc(Sessions, sessionId, null);
    assert.equal(state.status, 'idle');
    assert.equal(state.submission, null);
    assert.equal(state.pendingTail, 0);
    assert.equal(state.activeEvent, null);
    assert.equal(await choose(transaction), null);
  }, BACKGROUND_CONTEXT);
});

void test(
  'a direct wake stays off the model queue when a session update reschedules the running session',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const storage = new MemoryStorage();
    const session = await openIdleSession(storage);
    const { target } = directTarget();

    await dedicateSession(session);
    await session.commit((transaction) => acceptInputs({ transaction, scope: target, inputs: [] }), BACKGROUND_CONTEXT);
    await session.commit((transaction) => enqueue(transaction, target.sessionId), BACKGROUND_CONTEXT);

    const restored = createSession(storage);
    assert.equal(await restored.commit(choose, BACKGROUND_CONTEXT), null);
  },
);

void test(
  'a lost worker leaves a direct wake available only before the run was claimed',
  { timeout: TEST_TIMEOUT_MS },
  async () => {
    const storage = new MemoryStorage();
    const session = await openIdleSession(storage);
    const { command, target } = directTarget();
    const { sessionId } = target;
    const first = { sessionId, leaseId: crypto.randomUUID() };
    const replacement = { sessionId, leaseId: crypto.randomUUID() };
    const next = {
      sessionId,
      exoWake: { ...target.exoWake, occurrenceId: crypto.randomUUID(), runId: crypto.randomUUID() },
    };

    await dedicateSession(session);

    const admitted = await session.commit(
      (transaction) => acceptInputs({ transaction, scope: target, inputs: [] }),
      BACKGROUND_CONTEXT,
    );
    const [event] = admitted;

    assert.ok(event);

    const toolUseId = event.id;

    await admitWorkerExposure(session, first, admitted);
    await session.commit((transaction) => recoverLocalWorkerLease(transaction, first), BACKGROUND_CONTEXT);

    const restored = createSession(storage);

    async function send(owner: typeof restored, input: typeof target) {
      return await owner.commit(
        (transaction) => acceptInputs({ transaction, scope: input, inputs: [] }),
        BACKGROUND_CONTEXT,
      );
    }

    async function claim(owner: typeof restored, worker: typeof first) {
      return await owner.commit(
        (transaction) => claimWakeCommand(transaction, { ...worker, toolUseId }),
        BACKGROUND_CONTEXT,
      );
    }

    async function sendSuccess(worker: typeof first) {
      const result = preflightManagedEvents([{ type: 'user.tool_result', tool_use_id: toolUseId }]);
      const scope = { sessionId, workerLeaseId: worker.leaseId };

      return await restored.commit(
        (transaction) => acceptInputs({ transaction, scope, inputs: result }),
        BACKGROUND_CONTEXT,
      );
    }

    assert.deepEqual(await send(restored, next), []);
    assert.deepEqual(await send(restored, target), admitted);
    await assert.rejects(claim(restored, first), { status: HttpStatusCode.Forbidden });

    const feed = await listManagedEvents(restored, { sessionId, workerLeaseId: replacement.leaseId });

    await admitWorkerExposure(restored, replacement, feed.data);
    await assert.rejects(sendSuccess(replacement), { status: HttpStatusCode.Forbidden });
    assert.deepEqual(await claim(restored, replacement), command);
    await assert.rejects(sendSuccess(first), { status: HttpStatusCode.Forbidden });

    const afterClaim = createSession(storage);

    await afterClaim.commit((transaction) => recoverLocalWorkerLease(transaction, first), BACKGROUND_CONTEXT);
    assert.deepEqual(await send(afterClaim, next), []);

    const lost = await afterClaim.commit(
      (transaction) => recoverLocalWorkerLease(transaction, replacement),
      BACKGROUND_CONTEXT,
    );

    assert.equal(lost.changed, true);
    assert.deepEqual(await send(afterClaim, target), admitted);
    await assert.rejects(claim(afterClaim, replacement), { status: HttpStatusCode.Forbidden });

    const results = await listManagedEvents(afterClaim, { sessionId, types: ['user.tool_result'] });

    assert.equal(results.data.length, 1);
    assert.equal(results.data[0]?.['tool_use_id'], toolUseId);
    assert.equal(results.data[0]?.['is_error'], true);

    const resumed = await send(afterClaim, next);

    assert.equal(resumed.length, 1);
  },
);

void test(
  'passive inspection keeps approval and missing threads out of computer demand',
  { timeout: 5000 },
  async () => {
    const session = await openWaitingSession({ nativeKind: 'worker', stage: 'approval' });
    const sessionId = SESSION_ID;
    const threadId = 'sthr_unopened';
    const scope = { workspaceId: WORKSPACE_ID, agentId: 'agent_1' };
    const meta = {
      id: sessionId,
      publicId: sessionId,
      scope,
      state: 'live',
      origin: null,
      receipt: null,
      revision: 1,
      at: null,
    } as const;

    await session.commit(async (transaction) => {
      await ActiveNativeSessions.put(transaction, sessionId, sessionId);
      await registerManagedChild(transaction, { ...primarySessionOpen(), parentThreadId: THREAD_ID, threadId });
    }, BACKGROUND_CONTEXT);

    async function inspect() {
      const contacts: Array<string> = [];
      const response = await inspectManagedCalls({
        method: 'callDiagnostics',
        reader: session,
        meta,
        input: { sessionId, leaseId: null },
        delegate: (agentId) => {
          contacts.push(agentId);

          return assert.fail('An unopened delegate cannot be contacted');
        },
      });

      assert.deepEqual(contacts, []);

      return Schema.decodeUnknownSync(Schema.Array(CallSnapshot), { onExcessProperty: 'error' })(await response.json());
    }

    const [waiting, missing] = await inspect();

    assert.equal(waiting?.needsComputer, false);
    assert.equal(missing?.needsComputer, null);

    const confirmation = preflightManagedEvents([
      { type: 'user.tool_confirmation', tool_use_id: TOOL_EVENT_ID, result: 'allow' },
    ]);

    await session.commit(
      (transaction) => acceptInputs({ transaction, scope: { sessionId }, inputs: confirmation }),
      BACKGROUND_CONTEXT,
    );

    const [ready] = await inspect();

    assert.equal(ready?.needsComputer, true);
  },
);
