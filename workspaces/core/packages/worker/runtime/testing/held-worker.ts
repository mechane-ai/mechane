import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, Harness } from '@earendil-works/pi-durable';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { Deferred, Effect, Exit } from 'effect';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { appendManagedEvent, processManagedEvent } from '../src/managed/event-log/write.ts';
import { waitManagedTool } from '../src/managed/external-tools.ts';
import { inspectHeldWork } from '../src/managed/held-work-cancellation.ts';
import { transition } from '../src/managed/lifecycle.ts';
import { managedToolExtension } from '../src/managed/pi-tools.ts';
import { ActiveNativeSessions, Sessions, Slot } from '../src/managed/scheduler.ts';
import { registerManagedPrimary } from '../src/managed/thread-registration.ts';

export const sessionId = 'sesn_held';
export const threadId = 'sthr_primary';
export const workspaceId = 'workspace';
const principalId = 'owner';
export const leaseId = 'lease_held';

export async function heldWorker({ testing }: { readonly testing: TestContext }) {
  const directory = await mkdtemp(join(tmpdir(), 'held-work-'));
  const path = join(directory, 'session.sqlite');
  const handles: Array<Harness> = [];
  testing.after(async () => {
    try {
      for (const handle of handles) {
        await handle.close(context);
      }
    } finally {
      await rm(directory, { recursive: true });
    }
  });
  const models = createModels();
  const provider = fauxProvider();
  const selected = provider.getModel();
  const tools = [{ type: 'agent_toolset_20260401' }];
  const waiting = Deferred.makeUnsafe<void>();
  const request = fauxToolCall('bash', { command: 'pwd' });
  provider.setResponses([fauxAssistantMessage(request, { stopReason: 'toolUse' })]);
  models.setProvider(provider.provider);

  async function open() {
    const storage = await openNodeSqliteStorage(path);
    const registry = createRegistry();
    const harness = await Harness.open(storage, { registry, models }, context);
    handles.push(harness);
    registry.install(
      managedToolExtension({
        sessionId,
        tools,
        dispatch: ({ call, context: toolContext }) =>
          waitManagedTool({
            harness,
            call,
            context: toolContext,
            wake: () => Deferred.doneUnsafe(waiting, Exit.void),
            exclusive: async (_signal, operation) => await operation(testing.signal),
            isDispatchHeld: async () => false,
            withDispatchAdmission: async (commit) => await commit(),
            evaluate: async () => ({ evaluated_permission: 'allow', evaluation: { type: 'always_allow' } }),
          }),
      }),
    );

    return harness;
  }

  const harness = await open();
  const model = { provider: selected.provider, modelId: selected.id };
  const root = await harness.root(context, { agent: { model } });
  const submission = await harness.commit(async (transaction) => {
    await registerManagedPrimary(transaction, {
      sessionId,
      threadId,
      runtimeMechId: 'runtime',
      environmentId: 'env_installed',
      creatorId: principalId,
      agent: { id: 'agent', name: 'agent', version: 1, model },
      model: selected.id,
      tools,
      system: '',
      initialEvents: [],
    });
    const message = await appendManagedEvent(
      transaction,
      { sessionId },
      { type: 'user.message', content: [{ type: 'text', text: 'first' }] },
    );
    const state = await transaction.doc(Sessions, sessionId, null);
    Object.assign(state, {
      id: sessionId,
      publicSessionId: sessionId,
      threadId,
      conversation: root.id,
      activeEvent: message.id,
      activation: 'original',
    });
    const slot = await transaction.doc(Slot);
    slot.owner = sessionId;
    await transition(transaction, { sessionId, status: 'running' });
    await ActiveNativeSessions.put(transaction, sessionId, sessionId);
    await processManagedEvent(transaction, sessionId, message.id);
    state.submission = await root.submit(transaction, { type: 'input', content: 'first', requestId: message.id });

    return state.submission;
  }, context);
  await Effect.runPromise(Deferred.await(waiting), { signal: testing.signal });
  const review = await inspectHeldWork({ reader: harness, sessionId, leaseId });
  const changes = { ...review, revision: 1, workId: 'work_held', leaseId, credentialId: crypto.randomUUID() };
  const mutation = {
    sessionId,
    principalId,
    isAdmin: true,
    mutationId: 'cancel',
    kind: 'cancel-held',
    changes,
  } as const;

  return { harness, open, mutation, submission, provider, path, review };
}
