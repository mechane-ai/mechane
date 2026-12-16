import { WorkspaceList, WorkspacePolicy } from '@mechane/protocol';
import {
  closeInstalledContext,
  createAccount,
  createInstalledContext,
  readInstalledComputer,
  readSandboxMachines,
  requireFixtures,
  runCli,
  runInstalledBash,
  setMachineLimit,
  startCommandGate,
  waitFor,
} from '@mechane/testing';
import type { ManagedContext, ScenarioInput } from '@mechane/testing';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { InstalledAllocationStatus } from './guest-loss-proof.ts';

const DISPATCH_TIMEOUT_MS = 150_000;
const BOTH_SHELLS_TIMEOUT_MS = 300_000;

type Candidate = {
  readonly context: ManagedContext;
  readonly gate: Awaited<ReturnType<typeof startCommandGate>>;
  readonly result: Promise<readonly [PromiseSettledResult<string>]>;
};

async function verifyIdleCapacity(context: ManagedContext): Promise<void> {
  const { client, session, stack, environment } = context;
  const marker = randomUUID();

  async function verifyUnallocated(): Promise<void> {
    const queue = await client.beta.environments.work.stats(environment.id);
    const status = await readInstalledComputer(context, InstalledAllocationStatus, { path: '/allocation' });

    assert.equal(queue.depth, 0, 'A session without a pending tool queued a computer');
    assert.equal(status.allocation, null);
  }

  await verifyUnallocated();
  requireFixtures(stack).model.configure({ marker, replies: [{ text: marker }] });
  await client.beta.sessions.events.send(session.id, {
    events: [{ type: 'user.message', content: [{ type: 'text', text: marker }] }],
  });
  await waitFor({
    name: 'a model-only turn to finish without a worker',
    read: () => client.beta.sessions.events.list(session.id, { types: ['agent.message'] }),
    accept: (history) => history.data.some((event) => event.type === 'agent.message'),
  });

  await verifyUnallocated();
}

export async function installedCapacityProtectsPhysicalMachines({ stack }: ScenarioInput): Promise<void> {
  const owner = await createAccount({ stack, login: requireFixtures(stack).github.users.owner.login });
  const listed = await runCli({ stack, account: owner, args: ['workspace', 'list'], schema: WorkspaceList });
  const workspace = listed.workspaces.find((candidate) => candidate.name === 'Softmax');

  assert.ok(workspace !== undefined, 'The fixture installation workspace is missing');

  const administrator = { ...owner, workspaceId: workspace.id };

  const before = await runCli({
    stack,
    account: administrator,
    args: ['workspace', 'policy', 'show', workspace.id],
    schema: WorkspacePolicy,
  });

  const baseline = new Set(await readSandboxMachines(stack));

  async function currentMachines() {
    const machines = await readSandboxMachines(stack);

    return machines.filter((id) => !baseline.has(id));
  }

  const contexts = new Set<ManagedContext>();
  const failures: Array<unknown> = [];
  const gates = await Promise.all([startCommandGate({ stack }), startCommandGate({ stack })]);
  const file = posix.join('/workspace', `.capacity-${randomUUID()}`);

  try {
    await setMachineLimit({ stack, account: administrator, machines: 0 });

    for (const name of ['capacity-left', 'capacity-right']) {
      contexts.add(await createInstalledContext({ stack, name }));
    }

    const [idle] = contexts;

    assert.ok(idle !== undefined);
    await verifyIdleCapacity(idle);

    const candidates: Array<Candidate> = [];

    for (const [index, context] of Array.from(contexts).entries()) {
      const gate = gates[index];

      assert.ok(gate !== undefined);

      const marker = context.session.id;
      const command = `test ! -e '${file}' && printf '%s' '${marker}' > '${file}' && curl -fsS '${gate.url}' && cat '${file}'`;
      const result = Promise.allSettled([runInstalledBash(context, { command, timeoutMs: BOTH_SHELLS_TIMEOUT_MS })]);

      candidates.push({ context, gate, result });
      await waitFor({
        name: 'the requested shell to reach session history',
        read: () => context.client.beta.sessions.events.list(context.session.id, { types: ['agent.tool_use'] }),
        accept: (history) => history.data.some((event) => event.type === 'agent.tool_use' && event.name === 'bash'),
      });
      await waitFor({
        name: 'the requested shell to reach the installed worker queue',
        read: () => context.client.beta.environments.work.stats(context.environment.id),
        accept: (stats) => stats.depth === index + 1,
      });
    }

    assert.deepEqual(await currentMachines(), [], 'Zero capacity started a physical machine');
    assert.ok(gates.every((gate) => gate.readRequests().length === 0));

    await setMachineLimit({ stack, account: administrator, machines: 1 });

    const admitted = await waitFor({
      name: 'one waiting shell to enter the single physical slot',
      timeoutMs: DISPATCH_TIMEOUT_MS,
      read: async () => candidates.find(({ gate }) => gate.readRequests().length > 0),
      accept: (candidate) => candidate !== undefined,
    });

    const [first, second] = candidates;

    assert.ok(first !== undefined && second !== undefined);
    assert.ok(admitted === first, 'A newer worker request overtook the oldest ready shell');

    const initialMachines = await currentMachines();

    assert.equal(initialMachines.length, 1, 'The contenders started more than one physical machine');
    assert.equal(second.gate.readRequests().length, 0);

    const occupied = await second.context.client.beta.environments.work.stats(second.context.environment.id);

    assert.equal(occupied.depth, 1, 'The installation dropped the second session while the slot was occupied');
    first.gate.release();

    const [firstResult] = await first.result;

    if (firstResult.status === 'rejected') {
      throw firstResult.reason;
    }

    assert.equal(firstResult.value.trim(), first.context.session.id);
    await closeInstalledContext(first.context);
    contexts.delete(first.context);

    await waitFor({
      name: 'the second shell to acquire the released slot',
      timeoutMs: DISPATCH_TIMEOUT_MS,
      read: async () => {
        const machines = await currentMachines();

        assert.ok(machines.length <= 1, 'The successor started before the first physical machine was removed');

        return second.gate.readRequests().length;
      },
      accept: (count) => count > 0,
    });

    const afterRelease = await currentMachines();

    assert.equal(afterRelease.length, 1, 'The old guest still occupies the slot after its successor started');
    assert.notDeepEqual(afterRelease, initialMachines, 'Distinct sessions shared a physical computer');
    second.gate.release();

    const [secondResult] = await second.result;

    if (secondResult.status === 'rejected') {
      throw secondResult.reason;
    }

    assert.equal(
      secondResult.value.trim(),
      second.context.session.id,
      'The successor could not claim its own workspace file',
    );
    assert.deepEqual(
      gates.map((gate) => gate.readRequests().length),
      [1, 1],
    );
  } catch (cause) {
    failures.push(cause);
    await stack.captureFailure('installed-capacity').catch(() => undefined);
  } finally {
    for (const gate of gates) {
      gate.release();
    }

    const closed = await Promise.allSettled(Array.from(contexts, closeInstalledContext));

    const restored = await Promise.allSettled([
      ...gates.map((gate) => gate.close()),
      setMachineLimit({ stack, account: administrator, machines: before.machines }),
    ]);

    for (const outcome of [...closed, ...restored]) {
      if (outcome.status === 'rejected') {
        failures.push(outcome.reason);
      }
    }
  }

  if (failures.length > 0) {
    throw new AggregateError(failures, 'The installed machine capacity scenario failed');
  }
}
