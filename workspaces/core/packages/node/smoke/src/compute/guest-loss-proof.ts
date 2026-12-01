import { HttpHeader, HttpStatusCode } from '@mechane/records';
import { SandboxReport, SandboxStopReceipt } from '@mechane/sandbox-wire';
import {
  readInstalledComputer,
  runInstalledBash,
  sendInstalledBashTurn,
  startCommandGate,
  waitFor,
  waitForInstalledRelease,
} from '@mechane/testing';
import type { ManagedContext } from '@mechane/testing';
import { Option, Schema } from 'effect';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { promisify } from 'node:util';

type BusyGuestInput = {
  readonly directory: string;
  readonly previousMachineId: string;
  readonly readFile: string;
  readonly digest: string;
};

const RECOVERY_TIMEOUT_MS = 120_000;
const rejectedCallbackStatuses: ReadonlySet<number> = new Set([HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden]);

export const InstalledAllocationStatus = Schema.Struct({
  allocation: Schema.NullOr(
    Schema.Struct({ generation: Schema.Int, state: Schema.Literals(['active', 'releasing', 'released']) }),
  ),
});

export async function verifyBusyGuestFileLoss(
  context: ManagedContext,
  { directory, previousMachineId, readFile, digest }: BusyGuestInput,
): Promise<void> {
  const { stack } = context;
  const sandbox = stack.sandbox;

  assert.ok(sandbox !== undefined);

  const gate = await startCommandGate({ stack });
  const marker = randomUUID();
  const savedPath = posix.join(directory, 'acknowledged');
  const unsavedPath = posix.join(directory, 'unsaved');
  const savedCommand = `printf '%s' '${marker}' > '${savedPath}'`;
  const lostCommand = `printf '%s' '${marker}' > '${unsavedPath}' && curl --fail --silent '${gate.url}'`;

  try {
    const before = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

    await sendInstalledBashTurn(context, { marker, commands: [savedCommand, lostCommand], reply: marker });
    await gate.waitForRequest({ count: 1 });

    const held = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });
    const originalMachineId = Option.getOrThrow(held.sandboxId);
    const savedGeneration = Option.getOrThrow(held.environment.committedGeneration);

    assert.notEqual(originalMachineId, previousMachineId);
    assert.notEqual(
      savedGeneration,
      Option.getOrNull(before.environment.committedGeneration),
      'The SDK acknowledged the edit before committing its generation',
    );

    const stop = Option.getOrUndefined(held.environment.stop);

    if (stop !== undefined) {
      assert.notEqual(Option.getOrNull(stop.machineId), originalMachineId, 'The busy guest began a graceful stop');
    }

    const pending = await readSessionEvents(context);
    const uses = pending.filter((event) => event.type === 'agent.tool_use');
    const savedUse = uses.find((event) => event.input['command'] === savedCommand);
    const lostUse = uses.find((event) => event.input['command'] === lostCommand);

    const savedResult = pending.find(
      (event) => event.type === 'user.tool_result' && event.tool_use_id === savedUse?.id,
    );

    assert.ok(savedUse !== undefined, 'The accepted edit is missing from SDK history');
    assert.ok(savedResult?.type === 'user.tool_result' && savedResult.is_error !== true);
    assert.ok(lostUse !== undefined);

    await sandbox.loseMachine(originalMachineId);

    const machinesAfterLoss = await sandbox.readMachines();

    assert.ok(!machinesAfterLoss.includes(originalMachineId));

    const afterLoss = await waitFor({
      name: 'the original held tool to report an uncertain outcome',
      timeoutMs: RECOVERY_TIMEOUT_MS,
      read: () => readSessionEvents(context),
      accept: (history) =>
        history.some((event) => event.type === 'user.tool_result' && event.tool_use_id === lostUse.id),
    });

    const lostResults = afterLoss.filter(
      (event) => event.type === 'user.tool_result' && event.tool_use_id === lostUse.id,
    );

    const failure = lostResults[0];

    assert.equal(lostResults.length, 1);
    assert.ok(failure?.type === 'user.tool_result' && failure.is_error === true);
    assert.equal(
      failure.content?.some((part) => part.type === 'text' && part.text.includes('may already have acted')),
      true,
    );

    const retired = await waitForInstalledRelease(context, { machineId: originalMachineId });
    const { receipt } = retired;

    assert.ok(retired.isPhysicallyAbsent);
    assert.equal(Option.getOrThrow(retired.report.environment.committedGeneration), savedGeneration);
    assert.equal(Option.getOrThrow(receipt.generation), savedGeneration);

    const replacement = await runInstalledBash(context, {
      command: `test ! -e '${unsavedPath}' && cat '${savedPath}' && printf '\\n' && ${readFile}`,
    });

    assert.equal(replacement.trim(), `${marker}\n${digest}`);
    assert.equal(gate.readRequests().length, 1, 'Recovery repeated an uncertain external effect');

    const current = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

    assert.notEqual(Option.getOrThrow(current.sandboxId), originalMachineId);

    const previousReceipt = await readInstalledComputer(context, SandboxStopReceipt, {
      path: stopReceiptPath(receipt),
    });

    assert.deepEqual(previousReceipt, receipt);
  } finally {
    await gate.close();
  }
}

type LostResultInput = {
  readonly context: ManagedContext;
  readonly sandbox: NonNullable<ManagedContext['stack']['sandbox']>;
};

export async function verifyLostInstalledResult({ context, sandbox }: LostResultInput): Promise<void> {
  const { stack, session } = context;

  const marker = randomUUID();
  const gate = await startCommandGate({ stack });
  const filename = `lost-result-${marker}`;
  const command = `curl --fail --silent '${gate.url}' && printf '%s' '${marker}' | tee '${filename}'`;
  const publications: Array<Request> = [];
  const respond = Promise.withResolvers<void>();

  const removeFault = stack.interceptGuestResults({
    sessionId: session.id,
    answer: async (request) => {
      publications.push(request);
      await respond.promise;

      return new Response(null, { status: HttpStatusCode.BadGateway });
    },
  });

  try {
    await sendInstalledBashTurn(context, { marker, commands: [command], reply: marker });
    await gate.waitForRequest({ count: 1 });

    const before = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });
    const originalMachineId = Option.getOrThrow(before.sandboxId);
    const originalAllocation = await readInstalledComputer(context, InstalledAllocationStatus, { path: '/allocation' });

    assert.equal(originalAllocation.allocation?.state, 'active');
    gate.release();

    const captured = await waitFor({
      name: 'the original guest to publish its confirmed result',
      read: async () => publications[0],
      accept: (request) => request !== undefined,
    });

    assert.ok(captured !== undefined);

    const staged = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

    assert.ok(Option.isSome(staged.environment.committedGeneration), 'The guest published before its files committed');

    const generation = staged.environment.committedGeneration.value;

    assert.notEqual(generation, Option.getOrUndefined(before.environment.committedGeneration));
    assert.equal(Option.getOrThrow(staged.sandboxId), originalMachineId);
    assert.ok(Option.isNone(staged.environment.stop), 'The guest was drained before its result was lost');

    const pending = await readSessionEvents(context);

    const originalUse = pending.find((event) => event.type === 'agent.tool_use' && event.input['command'] === command);

    assert.ok(originalUse !== undefined);
    assert.ok(!pending.some((event) => event.type === 'user.tool_result' && event.tool_use_id === originalUse.id));

    await sandbox.loseMachine(originalMachineId);

    const machinesAfterLoss = await sandbox.readMachines();

    assert.ok(!machinesAfterLoss.includes(originalMachineId));

    const recovered = await waitFor({
      name: 'the confirmed tool result after losing its publishing guest',
      timeoutMs: RECOVERY_TIMEOUT_MS,
      read: () => readSessionEvents(context),
      accept: (history) => history.some((event) => event.type === 'agent.message'),
    });

    const results = recovered.filter((event) => event.type === 'user.tool_result');

    assert.equal(results.length, 1);

    const result = results[0];

    assert.ok(result !== undefined);
    assert.equal(result.tool_use_id, originalUse.id);
    assert.notEqual(result.is_error, true);
    assert.equal(
      result.content?.some((part) => part.type === 'text' && part.text.trim() === marker),
      true,
    );

    removeFault();

    await verifyReplacement({
      context,
      sandbox,
      captured,
      filename,
      marker,
      originalMachineId,
      originalGeneration: originalAllocation.allocation.generation,
    });

    assert.equal(gate.readRequests().length, 1, 'Recovering a published result repeated its external effect');
  } finally {
    removeFault();
    respond.resolve();
    await gate.close();
  }
}

type ReplacementInput = LostResultInput & {
  readonly captured: Request;
  readonly filename: string;
  readonly marker: string;
  readonly originalMachineId: string;
  readonly originalGeneration: number;
};

async function verifyReplacement({
  context,
  sandbox,
  captured,
  filename,
  marker,
  originalMachineId,
  originalGeneration,
}: ReplacementInput): Promise<void> {
  const { stack } = context;
  const gate = await startCommandGate({ stack });
  const command = `cat '${filename}' && curl --fail --silent '${gate.url}'`;

  async function inspectReplacement(): Promise<void> {
    try {
      await gate.waitForRequest({ count: 1 });

      const replacement = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

      const replacementMachineId = Option.getOrThrow(replacement.sandboxId);

      assert.notEqual(replacementMachineId, originalMachineId);

      const machine = await sandbox.inspectMachine(replacementMachineId);

      assert.ok(machine !== undefined);

      const image = await promisify(execFile)('docker', ['inspect', '--format', '{{.Image}}', machine.containerId]);
      const installation = await stack.inspect();

      assert.equal(image.stdout.trim(), installation.guestImage);

      const ownership = await readInstalledComputer(context, InstalledAllocationStatus, { path: '/allocation' });

      assert.equal(ownership.allocation?.state, 'active');
      assert.ok(ownership.allocation.generation > originalGeneration);

      const source = new URL(captured.url);
      const target = new URL(source.pathname + source.search, stack.origin);
      const late = new Request(target, captured);

      late.headers.delete(HttpHeader.Host);

      const rejected = await fetch(late, { redirect: 'error' });

      await rejected.body?.cancel();
      assert.ok(
        rejectedCallbackStatuses.has(rejected.status),
        `The replacement accepted a callback from the lost allocation (${rejected.status})`,
      );
    } finally {
      gate.release();
    }
  }

  try {
    const [contents] = await Promise.all([runInstalledBash(context, { command }), inspectReplacement()]);

    assert.equal(contents.trim(), marker);
  } finally {
    await gate.close();
  }
}

export function stopReceiptPath({ operationId }: Pick<SandboxStopReceipt, 'operationId'>): string {
  return `/stop/${operationId}`;
}

async function readSessionEvents({ client, session }: ManagedContext) {
  const events = [];

  for await (const event of client.beta.sessions.events.list(session.id)) {
    events.push(event);
  }

  return events;
}
