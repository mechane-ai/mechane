import { BYTES_PER_MEBIBYTE, HttpMethod, HttpStatusCode } from '@mechane/records';
import {
  SandboxRecoveryCheckpointResult,
  SandboxReport,
  SandboxStopPhase,
  SandboxStopReceipt,
} from '@mechane/sandbox-wire';
import type { InstalledCheckpointRepair } from '@mechane/sandbox-wire';
import {
  readInstalledComputer,
  requestInstalledComputer,
  runInstalledBash,
  setMachineLimit,
  setWorkspacePolicy,
  waitFor,
  waitForInstalledRelease,
  withInstalledContext,
} from '@mechane/testing';
import type { ManagedContext, ScenarioInput } from '@mechane/testing';
import { Option, Schema } from 'effect';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { posix } from 'node:path';
import { promisify } from 'node:util';
import { InstalledAllocationStatus, stopReceiptPath, verifyBusyGuestFileLoss } from './guest-loss-proof.ts';
import { verifyRecoveryHandoff } from './recovery-handoff.ts';

const MULTIPART_FILE_BYTES = 33 * BYTES_PER_MEBIBYTE;

export async function checkpointedFilesSurviveMachineLoss({ stack }: ScenarioInput): Promise<void> {
  const id = randomUUID();

  await withInstalledContext({
    stack,
    name: `waiting-${id}`,
    run: async (waiting) => {
      const account = { ...waiting.account, workspaceId: stack.bootstrapWorkspaceId };
      const before = await setWorkspacePolicy({ stack, account, changes: { machines: 1 } });
      const failures: Array<unknown> = [];

      try {
        await verifyFileRecovery(waiting, id);
      } catch (cause) {
        failures.push(cause);
      } finally {
        await setMachineLimit({ stack, account, machines: before.machines }).catch((cause: unknown) =>
          failures.push(cause),
        );
      }

      if (failures.length > 0) {
        throw new AggregateError(failures, 'The one-slot file recovery failed', { cause: failures[0] });
      }
    },
  });
}

async function verifyFileRecovery(waiting: ManagedContext, id: string): Promise<void> {
  const { stack } = waiting;
  const sandbox = stack.sandbox;

  assert.ok(sandbox !== undefined);

  await withInstalledContext({
    stack,
    name: `checkpointed-files-${id}`,
    run: async (context) => {
      const directory = `.checkpoint-${id}/target`;
      const cacheMarker = `cache-${id}`;

      const saved = await runInstalledBash(context, { command: createCheckpointFilesCommand(directory, cacheMarker) });
      const digest = saved.trim();

      assert.match(digest, /^[a-f0-9]{64}$/);

      const initial = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });
      const machineId = Option.getOrThrow(initial.sandboxId);

      await sandbox.writeFile({ machineId, path: posix.join('/workspace', directory, 'late-write'), contents: digest });

      const original = await waitForInstalledRelease(context, { machineId });

      assert.equal(
        original.receipt.phase,
        SandboxStopPhase.Completed,
        Option.getOrUndefined(original.receipt.lastError),
      );
      assert.ok(original.isPhysicallyAbsent);

      assert.ok(Option.isNone(original.report.environment.checkpoint));

      const head = Option.getOrThrow(original.receipt.generation);

      assert.equal(Option.getOrThrow(original.report.environment.committedGeneration), head);

      const finalSave = original.report.environment.durability?.lastSave;

      assert.equal(finalSave?.mode, 'differential');
      assert.equal(finalSave.parts, 1);

      await sandbox.restart({ signal: 'SIGKILL' });

      const stopPath = stopReceiptPath(original.receipt);

      assert.deepEqual(await readInstalledComputer(context, SandboxStopReceipt, { path: stopPath }), original.receipt);

      const readFile = `node -e 'const fs=require("node:fs"),crypto=require("node:crypto");process.stdout.write(crypto.createHash("sha256").update(fs.readFileSync("${directory}/multipart")).digest("hex"))'`;

      const contents = await runInstalledBash(context, {
        command: [
          `test ! -e "$MECHANE_CACHE_HOME/${cacheMarker}"`,
          `test -d "$HOME/.cache" && test ! -e "$HOME/.cache/${cacheMarker}"`,
          `test "$(cat ${directory}/late-write)" = "${digest}"`,
          readFile,
        ].join(' && '),
      });

      assert.equal(contents.trim(), digest);

      const restored = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

      const firstSave = restored.environment.durability?.lastSave;

      assert.equal(firstSave?.mode, 'differential');
      assert.equal(firstSave.parts, 1);
      assert.deepEqual(firstSave.baselineGeneration, finalSave.baselineGeneration);
      assert.notDeepEqual(restored.environment.committedGeneration, original.report.environment.committedGeneration);

      await verifyBusyGuestFileLoss(context, { directory, previousMachineId: machineId, readFile, digest });

      const live = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });
      const heldMachineId = Option.getOrThrow(live.sandboxId);
      const machine = await sandbox.inspectMachine(heldMachineId);

      assert.ok(machine !== undefined);
      await promisify(execFile)('docker', [
        'exec',
        '--workdir',
        '/workspace',
        machine.containerId,
        'sh',
        '-c',
        `printf retained > "${directory}/live-only" && mkdir "${directory}/unreadable" && chmod 000 "${directory}/unreadable"`,
      ]);

      const blocked = await waitForInstalledRelease(context, { machineId: heldMachineId });

      assert.equal(blocked.receipt.phase, SandboxStopPhase.Failed, 'Unreadable files were recorded as saved');
      assert.equal(blocked.isPhysicallyAbsent, false, 'A failed save destroyed its live workspace');
      assert.deepEqual(blocked.report.environment.committedGeneration, live.environment.committedGeneration);

      const recovery = Option.getOrThrow(blocked.report.environment.recovery);
      const seen = await readInstalledComputer(context, InstalledAllocationStatus, { path: '/allocation' });

      assert.ok(seen.allocation?.state === 'releasing');
      assert.equal(recovery.machineId, heldMachineId);

      const repair = {
        generation: seen.allocation.generation,
        machineId: recovery.machineId,
        committedGeneration: Option.getOrNull(blocked.report.environment.committedGeneration),
        recoveryGeneration: recovery.generation,
      };

      const staleLease = await requestInstalledComputer(context, {
        path: recoveryCheckpointPath({ operationId: randomUUID() }),
        method: HttpMethod.Post,
        body: { ...repair, generation: repair.generation + 1 },
      });

      await staleLease.body?.cancel();
      assert.equal(staleLease.status, HttpStatusCode.Conflict);

      const staleFiles = await requestInstalledComputer(context, {
        path: recoveryCheckpointPath({ operationId: randomUUID() }),
        method: HttpMethod.Post,
        body: { ...repair, recoveryGeneration: randomUUID() },
      });

      assert.equal(staleFiles.status, HttpStatusCode.Conflict);
      assert.deepEqual(Schema.decodeUnknownSync(SandboxRecoveryCheckpointResult)(await staleFiles.json()), {
        _tag: 'RecoveryCheckpointRefused',
        reason: 'workspace_changed',
      });

      const after = await readInstalledComputer(context, SandboxReport, { path: '/workspace' });

      assert.deepEqual(after.environment.recovery, blocked.report.environment.recovery);
      assert.equal(
        await sandbox.readFile({ machineId: heldMachineId, path: posix.join('/workspace', directory, 'live-only') }),
        'retained',
      );

      await verifyRecoveryHandoff({
        context,
        waiting,
        directory,
        digest,
        readFile,
        generation: repair.generation,
        repair: () =>
          repairAndRelease({
            context,
            directory,
            containerId: machine.containerId,
            repair,
            failedStop: blocked.receipt,
          }),
      });

      assert.deepEqual(
        await readInstalledComputer(context, SandboxStopReceipt, { path: stopReceiptPath(blocked.receipt) }),
        blocked.receipt,
      );
    },
  });
}

type RepairInput = {
  readonly context: ManagedContext;
  readonly directory: string;
  readonly containerId: string;
  readonly repair: typeof InstalledCheckpointRepair.Encoded;
  readonly failedStop: SandboxStopReceipt;
};

async function repairAndRelease({ context, directory, containerId, repair, failedStop }: RepairInput): Promise<string> {
  await promisify(execFile)('docker', [
    'exec',
    containerId,
    'chmod',
    '700',
    posix.join('/workspace', directory, 'unreadable'),
  ]);

  const repairPath = recoveryCheckpointPath({ operationId: randomUUID() });

  await readInstalledComputer(context, SandboxRecoveryCheckpointResult, {
    path: repairPath,
    method: HttpMethod.Post,
    body: repair,
  });

  const savedReceipt = await waitFor({
    name: 'the owner to save the repaired guest without starting another worker',
    read: () => readInstalledComputer(context, SandboxRecoveryCheckpointResult, { path: repairPath }),
    accept: (receipt) => receipt._tag !== 'Pending',
  });

  assert.equal(savedReceipt._tag, 'Committed');
  assert.notEqual(savedReceipt.generation, repair.committedGeneration);

  const released = await waitForInstalledRelease(context, {
    machineId: repair.machineId,
    afterOperationId: failedStop.operationId,
  });

  assert.equal(released.receipt.phase, SandboxStopPhase.Completed, Option.getOrUndefined(released.receipt.lastError));
  assert.ok(released.isPhysicallyAbsent);

  const finalGeneration = Option.getOrThrow(released.receipt.generation);

  assert.notEqual(finalGeneration, savedReceipt.generation, 'Repair skipped the final frozen save');
  assert.equal(Option.getOrThrow(released.report.environment.committedGeneration), finalGeneration);

  return finalGeneration;
}

function recoveryCheckpointPath({ operationId }: { readonly operationId: string }): string {
  return `/workspace/recovery-checkpoints/${operationId}`;
}

function createCheckpointFilesCommand(directory: string, cacheMarker: string): string {
  const verifyCargoScratch = [
    'import os,tomllib',
    'from pathlib import Path',
    'config=tomllib.loads((Path.home().parent/".cargo/config.toml").read_text())',
    'build=Path(config["build"]["build-dir"])',
    'assert "{workspace-path-hash}" in build.parts and Path(os.environ["MECHANE_CACHE_HOME"]).resolve() in build.resolve().parents',
  ].join(';');

  const fileSetupSource = [
    'const fs=require("node:fs"),crypto=require("node:crypto"),cache=process.env.MECHANE_CACHE_HOME',
    'if(!cache || cache.startsWith(process.env.HOME+"/"))throw new Error("cache must be outside home")',
    'fs.mkdirSync(cache,{recursive:true})',
    `fs.mkdirSync("${directory}",{recursive:true})`,
    `fs.writeFileSync(cache+"/${cacheMarker}","reconstructible")`,
    `fs.writeFileSync(process.env.HOME+"/.cache/${cacheMarker}","reconstructible")`,
    'const cipher=crypto.createCipheriv("aes-256-ctr",Buffer.alloc(32),Buffer.alloc(16))',
    `const multipart=cipher.update(Buffer.alloc(${MULTIPART_FILE_BYTES}))`,
    `fs.writeFileSync("${directory}/multipart",multipart)`,
    'process.stdout.write(crypto.createHash("sha256").update(multipart).digest("hex"))',
  ].join(';');

  return `python3 -c '${verifyCargoScratch}' && node -e '${fileSetupSource}'`;
}
