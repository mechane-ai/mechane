import { HttpStatusCode } from '@mechane/records';
import { ManagedSandboxWorkAction, SandboxReport, SandboxStopPhase } from '@mechane/sandbox-wire';
import {
  readInstalledComputer,
  runInstalledBash,
  sendInstalledBashTurn,
  startCommandGate,
  waitFor,
  waitForInstalledRelease,
} from '@mechane/testing';
import type { ManagedContext } from '@mechane/testing';
import { Option } from 'effect';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { InstalledAllocationStatus } from './guest-loss-proof.ts';

const HANDOFF_TIMEOUT_MS = 150_000;

type Handoff = {
  readonly context: ManagedContext;
  readonly waiting: ManagedContext;
  readonly directory: string;
  readonly digest: string;
  readonly readFile: string;
  readonly generation: number;
  readonly repair: () => Promise<string>;
};

type ReplayRelease = () => Promise<number>;
type Gate = Awaited<ReturnType<typeof startCommandGate>>;

async function allocation(context: ManagedContext) {
  const status = await readInstalledComputer(context, InstalledAllocationStatus, { path: '/allocation' });

  return status.allocation;
}

export async function verifyRecoveryHandoff(input: Handoff): Promise<void> {
  const { context, waiting, directory, generation, repair } = input;
  const { stack } = context;
  const gate = await startCommandGate({ stack });
  const lost: { replay?: ReplayRelease } = {};

  const removeFault = stack.dropSandboxAcknowledgements({
    sessionId: context.session.id,
    action: ManagedSandboxWorkAction.Release,
    generation,
    dropped: (replay) => {
      lost.replay ??= replay;
    },
  });

  try {
    const command = `test ! -e '${directory}' && curl -fsS '${gate.url}'`;

    await sendInstalledBashTurn(waiting, { marker: randomUUID(), commands: [command], reply: 'finished' });
    await waitFor({
      name: 'a second session to queue behind the failed save',
      read: () => waiting.client.beta.environments.work.stats(waiting.environment.id),
      accept: (stats) => stats.depth === 1,
    });
    await verifyHeldSlot(input, gate);

    const finalGeneration = await repair();
    const replay = await waitFor({
      name: 'the repaired allocation to lose its release acknowledgement',
      timeoutMs: HANDOFF_TIMEOUT_MS,
      read: async () => lost.replay,
      accept: (request) => request !== undefined,
    });

    assert.ok(replay !== undefined);
    await verifyHeldSlot(input, gate);
    await stack.restart({ signal: 'SIGKILL' });
    removeFault();

    await verifyWaitingCommand(input, gate);
    await verifyRestoredFiles(input, finalGeneration, replay);
    assert.equal(gate.readRequests().length, 1, 'Handoff repeated the waiting shell effect');
  } finally {
    removeFault();
    await gate.close();
  }
}

async function verifyHeldSlot({ context, generation, waiting }: Handoff, gate: Gate): Promise<void> {
  assert.deepEqual(await allocation(context), { generation, state: 'releasing' });
  assert.equal(await allocation(waiting), null, 'An unconfirmed stop let a second session claim the slot');
  assert.equal(gate.readRequests().length, 0);
}

async function verifyWaitingCommand({ context, waiting, generation }: Handoff, gate: Gate): Promise<void> {
  await waitFor({
    name: 'the queued command to acquire the recovered slot after restart',
    timeoutMs: HANDOFF_TIMEOUT_MS,
    read: async () => gate.readRequests().length,
    accept: (requests) => requests > 0,
  });

  const admitted = await allocation(waiting);

  assert.deepEqual(await allocation(context), { generation, state: 'released' });
  assert.equal(admitted?.state, 'active');

  const computer = await readInstalledComputer(waiting, SandboxReport, { path: '/workspace' });
  const machineId = Option.getOrThrow(computer.sandboxId);

  gate.release();

  const history = await waitFor({
    name: 'the waiting shell to return a single result',
    read: () => waiting.client.beta.sessions.events.list(waiting.session.id),
    accept: (events) => events.data.some((event) => event.type === 'agent.message'),
  });
  const uses = history.data.filter((event) => event.type === 'agent.tool_use');
  const results = history.data.filter((event) => event.type === 'user.tool_result');

  assert.equal(uses.length, 1);
  assert.equal(results.length, 1);
  assert.equal(results[0]?.tool_use_id, uses[0]?.id);
  assert.notEqual(results[0]?.is_error, true);

  const released = await waitForInstalledRelease(waiting, { machineId });

  assert.equal(released.receipt.phase, SandboxStopPhase.Completed);
  assert.ok(released.isPhysicallyAbsent);

  await waitFor({
    name: 'the waiting session to return its own allocation after a clean stop',
    timeoutMs: HANDOFF_TIMEOUT_MS,
    read: () => allocation(waiting),
    accept: (current) => current?.state === 'released' && current.generation === admitted.generation,
  });
}

async function verifyRestoredFiles(
  { context, generation, directory, digest, readFile }: Handoff,
  finalGeneration: string,
  replay: ReplayRelease,
): Promise<void> {
  const gate = await startCommandGate({ stack: context.stack });
  const command = `curl -fsS '${gate.url}' && cat '${directory}/live-only' && printf '\\n' && ${readFile}`;

  async function rejectStaleRelease(): Promise<void> {
    try {
      await gate.waitForRequest({ count: 1 });

      const replacement = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });
      const startup = Option.getOrThrow(replacement.environment.startup);
      const owner = await allocation(context);

      assert.equal(Option.getOrThrow(startup.restoration).generation, finalGeneration);
      assert.ok(owner?.state === 'active' && owner.generation > generation);
      assert.equal(await replay(), HttpStatusCode.Conflict, 'The old release was accepted on the restored guest');
      assert.deepEqual(await allocation(context), owner);
    } finally {
      gate.release();
    }
  }

  try {
    const [preserved] = await Promise.all([runInstalledBash(context, { command }), rejectStaleRelease()]);

    assert.equal(preserved.trim(), `retained\n${digest}`);
  } finally {
    await gate.close();
  }
}
