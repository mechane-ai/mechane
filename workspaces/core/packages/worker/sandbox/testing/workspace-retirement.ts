import {
  Bytes,
  HttpStatusCode,
  MachineId,
  MechId,
  ModelToolCallId,
  RecordId,
  SandboxOperationId,
  WorkspaceId,
} from '@mechane/records';
import { evidenceOwnerKey, ExecutionStatus, FileCheckpointPurpose } from '@mechane/sandbox-store';
import type { WorkspaceSnapshot } from '@mechane/sandbox-store';
import {
  ExecutionId,
  ReceiptStatus,
  SandboxAction,
  SandboxCheckpointResult,
  SandboxPhase,
} from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { DateTime, Deferred, Duration, Effect, Option, Result } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkpointInactiveEnvironment } from '../src/checkpoints/checkpoint-inactive-environment.ts';
import { commitCheckpoint } from '../src/checkpoints/commit-checkpoint.ts';
import {
  reconcileInstalledTool,
  prepareInstalledToolCheckpoint,
} from '../src/checkpoints/installed-tool-checkpoint.ts';
import { managePortable } from '../src/maintenance/manage-portable.ts';
import type { MachineProvider, WorkspaceFiles } from '../src/types.ts';
import { destroyInstalledWorkspace, releaseInstalledWorkspace } from '../src/workspace/installed-session-workspace.ts';
import { observeInstalledMachineLoss } from '../src/workspace/observe-installed-machine-loss.ts';
import { retireWorkspace } from '../src/workspace/retire-workspace.ts';
import { workspaceOwnerKey } from '../src/workspace/workspace-part-key.ts';
import { sqliteStore } from './store/sqlite-store.ts';

const machineId = MachineId.make('d59354ae-4ab0-43b1-a2ba-e1ef281f4709');
const generation = RecordId.make('b069f632-7b10-4e16-8fca-126dd5b229ff');
const previous = RecordId.make('10286748-5ffb-46f9-8d37-cf9739da9cda');
const operationId = SandboxOperationId.make('34995087-fe48-4793-8564-eb2a3bf1d76c');
const checkpointId = SandboxOperationId.make('498bf63b-1d9d-4c96-aaf2-b755c1bbf780');
const SESSION_TEST_KEYS = 8031;
const OUTAGE_ON_DELETE_CALL = 2;
const terminalId = ExecutionId.make('b65c148e-77c3-4272-bd86-5cbf58b61ea2');
const dispatchedId = ExecutionId.make('50fb650d-7992-4f8c-9e8a-45dd8752860d');
const archive = { bytes: 1, parts: 1, sha256: 'a'.repeat(64) } as const;
const request = { action: SandboxAction.Delete, operationId: Option.some(operationId) } as const;

type FixtureInput = { readonly beforePut?: () => Promise<void> };

function fixtureObject({ key }: { readonly key: string }): R2Object {
  return {
    key,
    version: 'fixture',
    size: 1,
    etag: 'fixture',
    httpEtag: '"fixture"',
    checksums: { toJSON: () => ({}) },
    uploaded: new Date(0),
    storageClass: 'Standard',
    writeHttpMetadata: () => undefined,
  };
}

function retirementFixture({ beforePut = async () => undefined }: FixtureInput = {}) {
  const database = sqliteStore();
  const store = database.store;
  const now = DateTime.nowUnsafe();
  const objects = new Set<string>([`sandboxes/retirement/${previous}/manifest.json`]);

  const snapshot: WorkspaceSnapshot = {
    generation: previous,
    parent: Option.none(),
    archive,
    manifestSha256: Option.none(),
    capturedMachineId: Option.some(machineId),
    capturedAt: Option.some(now),
    capturedSequence: Option.none(),
  };

  store.openMachine({ machineId, now });
  store.readyMachine({ machineId, now });
  store.commitWorkspace({ ...snapshot, shouldClearRecovery: false });

  const bucket: R2Bucket = {
    put: async (key) => {
      await beforePut();
      objects.add(key);

      return fixtureObject({ key });
    },
    list: async ({ prefix, limit } = {}) => {
      const matching = [...objects].filter((key) => key.startsWith(prefix ?? ''));
      const keys = matching.slice(0, limit);
      const page = { objects: keys.map((key) => fixtureObject({ key })), delimitedPrefixes: [] };

      if (matching.length > keys.length) {
        return { ...page, truncated: true, cursor: 'fixture-next-page' };
      }

      return { ...page, truncated: false };
    },
    delete: async (keys) => {
      if (typeof keys === 'string') {
        objects.delete(keys);

        return;
      }

      for (const key of keys) {
        objects.delete(key);
      }
    },
    head: async () => {
      throw new Error('retirement does not inspect R2 objects');
    },
    get: async () => {
      throw new Error('retirement does not read R2 objects');
    },
    createMultipartUpload: async () => {
      throw new Error('retirement does not create R2 uploads');
    },
    resumeMultipartUpload: () => {
      throw new Error('retirement does not resume R2 uploads');
    },
  };

  const provider: MachineProvider = {
    startupTimeout: () => Duration.seconds(1),
    start: async () => {
      throw new Error('retirement does not start a machine');
    },
    connect: async () => Option.none(),
    restoredWorkspace: async () => false,
    snapshotReport: async () => Option.none(),
    isAbsent: async () => false,
    confirmsIdentity: async () => false,
    stop: async (input) => {
      assert.equal(input.machineId, machineId);
      assert.equal(Option.isNone(input.checkpoint), true);
    },
  };

  const workspace: WorkspaceFiles = { bucket, owner: 'retirement' };
  const input = { store, provider, workspace, providerName: 'container', request };

  function checkpoint({ purpose }: { readonly purpose: FileCheckpointPurpose }): void {
    store.saveCheckpoint({
      generation,
      parent: Option.some(previous),
      machineId,
      startedAt: now,
      archive: Option.some(archive),
      part: archive.parts,
      capturedSequence: Option.none(),
      isAborting: false,
      purpose,
    });
  }

  return { ...input, checkpoint, objects, close: database.close };
}

void test('retirement releases a full baseline only after the last differential is superseded', async (context) => {
  const fixture = retirementFixture();
  const { store } = fixture;

  context.after(fixture.close);

  const base = Option.getOrThrow(store.workspace().head);
  const baseline = { generation: previous, ...archive };
  const differential = { baseline, differential: archive };
  const first = { ...base, generation, parent: Option.some(previous), archive: differential };

  store.commitWorkspace({ ...first, shouldClearRecovery: false });

  const subsequentGeneration = RecordId.make('78c9dbb4-3b15-4200-8407-3714c791a6b3');
  const subsequent = { ...first, generation: subsequentGeneration, parent: Option.some(generation) };

  store.commitWorkspace({ ...subsequent, shouldClearRecovery: false });
  await retireWorkspace(fixture);

  const baseKey = `sandboxes/retirement/${previous}/manifest.json`;

  assert.ok(fixture.objects.has(baseKey));

  const replacement = RecordId.make('635a2d14-68cc-4e45-a2bc-451fcfab1fee');
  const full = { ...base, generation: replacement, parent: Option.some(subsequentGeneration) };

  store.commitWorkspace({ ...full, shouldClearRecovery: false });
  await retireWorkspace(fixture);
  await retireWorkspace(fixture);

  assert.ok(!fixture.objects.has(baseKey));
});

void test(
  'explicit retirement fences a delayed automatic manifest before deleting its home',
  { timeout: 5000 },
  async () => {
    const held = Deferred.makeUnsafe<void>();
    const started = Deferred.makeUnsafe<boolean>();

    const fixture = retirementFixture({
      beforePut: async () => {
        await Effect.runPromise(Deferred.succeed(started, true));
        await Effect.runPromise(Deferred.await(held));
      },
    });

    fixture.checkpoint({ purpose: FileCheckpointPurpose.cases.Automatic.make({ operationId: checkpointId }) });

    const checkpoint = Option.getOrThrow(fixture.store.workspace().checkpoint);

    const publish: () => Promise<Result.Result<void, unknown>> = async () => {
      const promise = commitCheckpoint({ ...fixture, checkpoint, archive });
      const result = await capturePromise({ promise });

      await Effect.runPromise(Deferred.succeed(started, false));

      return result;
    };

    const publishing = publish();

    try {
      assert.equal(await Effect.runPromise(Deferred.await(started)), true);

      const now = DateTime.nowUnsafe();
      const timeout = Duration.seconds(1);

      fixture.store.claimExecution({ request: { executionId: terminalId, command: 'saved effect', timeout }, now });
      fixture.store.dispatchExecution({ executionId: terminalId, machineId, now });
      fixture.store.settleExecution({
        executionId: terminalId,
        machineId,
        now,
        receipt: {
          state: ReceiptStatus.Exited,
          exitCode: 0,
          duration: Duration.millis(1),
          output: { text: 'saved result', omittedBytes: Bytes.make(0) },
        },
      });

      const terminal = fixture.store.execution({ executionId: terminalId });

      fixture.store.claimExecution({
        request: { executionId: dispatchedId, command: 'external effect', timeout },
        now,
      });
      fixture.store.dispatchExecution({ executionId: dispatchedId, machineId, now });

      const admitted = await managePortable(fixture);

      assert.equal(admitted.phase, SandboxPhase.Retire);
      assert.equal(Option.getOrThrow(admitted.environment.checkpoint).generation, generation);
      assert.equal(Option.getOrThrow(admitted.environment.committedGeneration), previous);

      await Effect.runPromise(Deferred.succeed(held, undefined));
      Result.getOrThrow(await publishing);

      assert.equal(Option.getOrThrow(fixture.store.workspace().head).generation, previous);

      await managePortable(fixture);

      const report = await managePortable(fixture);

      assert.equal(report.phase, SandboxPhase.Done);
      assert.equal(report.status, 'empty');
      assert.equal(Option.isNone(fixture.store.workspace().head), true);
      assert.equal(Option.isNone(fixture.store.workspace().retired), true);
      assert.equal(fixture.objects.size, 0);
      assert.deepEqual(fixture.store.execution({ executionId: terminalId }), terminal);
      assert.equal(
        Option.getOrThrow(fixture.store.execution({ executionId: dispatchedId })).status,
        ExecutionStatus.Uncertain,
      );

      const nextMachineId = MachineId.make('30264fd4-e833-42cd-8da1-f1e354f34b44');

      fixture.store.openMachine({ machineId: nextMachineId, now });
      fixture.store.readyMachine({ machineId: nextMachineId, now });
      fixture.store.loseMachine({ machineId: nextMachineId, now });

      const afterLoss = await managePortable({
        ...fixture,
        request: { action: SandboxAction.Show, operationId: Option.none() },
      });

      assert.equal(afterLoss.status, 'empty');
    } finally {
      await Effect.runPromise(Deferred.succeed(held, undefined));
      await Promise.allSettled([publishing]);
      fixture.close();
    }
  },
);

void test(
  'canceling before retirement resumes the same automatic checkpoint on the live machine',
  { timeout: 5000 },
  async () => {
    const fixture = retirementFixture();

    try {
      fixture.checkpoint({ purpose: FileCheckpointPurpose.cases.Automatic.make({ operationId: checkpointId }) });

      const original = Option.getOrThrow(fixture.store.workspace().checkpoint);

      await managePortable(fixture);

      const cancelled = await managePortable({
        ...fixture,
        request: { ...fixture.request, action: SandboxAction.Cancel },
      });

      assert.equal(Option.getOrThrow(cancelled.environment.committedGeneration), previous);
      assert.equal(Option.getOrThrow(cancelled.sandboxId).toString(), machineId.toString());
      assert.equal(Option.getOrThrow(cancelled.action), SandboxAction.Cancel);

      const checkpoint = Option.getOrThrow(fixture.store.workspace().checkpoint);

      assert.equal(checkpoint.lease, original.lease);

      await commitCheckpoint({ ...fixture, checkpoint, archive });

      assert.equal(Option.getOrThrow(fixture.store.workspace().head).generation, generation);
    } finally {
      fixture.close();
    }
  },
);

const required = [
  {
    name: 'Drain checkpoint',
    prepare: ({ fixture }: { readonly fixture: ReturnType<typeof retirementFixture> }) => {
      fixture.checkpoint({ purpose: FileCheckpointPurpose.cases.Drain.make({ operationId: checkpointId, machineId }) });
    },
  },
  {
    name: 'Activation checkpoint',
    prepare: ({ fixture }: { readonly fixture: ReturnType<typeof retirementFixture> }) => {
      fixture.checkpoint({ purpose: FileCheckpointPurpose.cases.Activation.make({ operationId: checkpointId }) });
    },
  },
  {
    name: 'recovery fence',
    prepare: ({ fixture }: { readonly fixture: ReturnType<typeof retirementFixture> }) => {
      fixture.store.recoverWorkspace({ machineId, generation, reason: 'fixture recovery is required' });
    },
  },
] as const;

for (const barrier of required) {
  void test(`retirement preserves a required ${barrier.name} and its committed home`, { timeout: 5000 }, async () => {
    const fixture = retirementFixture();

    try {
      barrier.prepare({ fixture });

      const before = fixture.store.workspace();

      await assert.rejects(managePortable(fixture), { _tag: 'PortableMaintenanceRefused' });
      assert.deepEqual(fixture.store.workspace(), before);
      assert.equal(Option.isNone(fixture.store.portableMaintenance()), true);
    } finally {
      fixture.close();
    }
  });
}

void test('installed session deletion retries partial batches and preserves adjacent sessions', async () => {
  const fixture = retirementFixture();
  const owner = { workspaceId: WorkspaceId.make(previous), mechId: MechId.make(generation) };

  fixture.store.bindCapacity({ owner: { ...owner, isInstalled: true }, reservation: Option.none() });

  const filePrefix = workspaceOwnerKey(fixture.workspace);
  const evidencePrefix = evidenceOwnerKey(owner);
  const neighbor = `sandboxes/${fixture.workspace.owner}-neighbor/manifest`;
  const neighborEvidence = `${evidenceOwnerKey({ ...owner, mechId: MechId.make(previous) })}capture`;
  const retained = new Set([neighbor, neighborEvidence]);

  for (let index = 0; index < SESSION_TEST_KEYS; index += 1) {
    fixture.objects.add(`${filePrefix}${index}`);
    fixture.objects.add(`${evidencePrefix}${index}`);
  }

  for (const key of retained) {
    fixture.objects.add(key);
  }

  const original = fixture.workspace.bucket;
  let calls = 0;

  const bucket: R2Bucket = {
    ...original,
    delete: async (keys) => {
      calls += 1;

      if (calls === OUTAGE_ON_DELETE_CALL) {
        throw new Error('injected bucket outage');
      }

      await original.delete(keys);
    },
  };

  const provider = { ...fixture.provider, isAbsent: async () => true };
  const workspace = { ...fixture.workspace, bucket };
  const input = { store: fixture.store, workspace, provider, owner };

  try {
    await assert.rejects(destroyInstalledWorkspace(input), /injected bucket outage/u);
    assert.ok(Option.isSome(fixture.store.workspace().head));
    assert.equal(await destroyInstalledWorkspace(input), false);
    assert.ok(Option.isSome(fixture.store.workspace().head));
    assert.equal(await destroyInstalledWorkspace(input), true);
    assert.deepEqual(fixture.objects, retained);
    assert.ok(Option.isNone(fixture.store.workspace().head));
    assert.equal(await destroyInstalledWorkspace(input), true);
    assert.deepEqual(fixture.objects, retained);
  } finally {
    fixture.close();
  }
});

void test('installed recovery requires physical absence and the recorded generation', async () => {
  const fixture = retirementFixture();
  const { store } = fixture;

  try {
    store.bindInstalledBaseline({ machineId, generation: Option.some(Option.some(previous)) });

    const head = Option.getOrThrow(store.workspace().head);

    store.commitWorkspace({ ...head, generation, parent: Option.some(previous), shouldClearRecovery: false });

    assert.equal(await observeInstalledMachineLoss(fixture), false);
    assert.equal(Option.getOrThrow(store.liveMachine()).id, machineId);

    const provider = { ...fixture.provider, isAbsent: async () => true };

    assert.equal(await observeInstalledMachineLoss({ store, provider }), true);
    assert.equal(Option.isNone(store.liveMachine()), true);
    assert.deepEqual(checkpointInactiveEnvironment({ store }), { _tag: 'Committed', generation });

    store.clearWorkspace();

    assert.equal(checkpointInactiveEnvironment({ store })._tag, 'Failed');
  } finally {
    fixture.close();
  }
});

void test('confirmed legacy loss and an explicit empty installed baseline have different recovery outcomes', async () => {
  const cases = [
    { baseline: Option.none(), result: 'Failed', release: HttpStatusCode.Gone },
    { baseline: Option.some(Option.none()), result: 'Unallocated', release: HttpStatusCode.NoContent },
  ];

  for (const { baseline, result, release } of cases) {
    const fixture = retirementFixture();
    const { store } = fixture;

    try {
      store.clearWorkspace();
      store.bindInstalledBaseline({ machineId, generation: baseline });

      const provider = { ...fixture.provider, isAbsent: async () => true };

      assert.equal(await observeInstalledMachineLoss({ store, provider }), true);
      assert.equal(checkpointInactiveEnvironment({ store })._tag, result);
      assert.equal(await releaseInstalledWorkspace({ ...fixture, provider }), release);
    } finally {
      fixture.close();
    }
  }
});

void test('a conflicting delivery cannot discard a committed tool result', { timeout: 5000 }, async (context) => {
  const fixture = retirementFixture();
  const { store, workspace, objects } = fixture;
  context.after(fixture.close);

  const guest = {
    fetch: async () => new Response(),
    startup: async () => Option.none(),
    health: async () => true,
    execute: async () => assert.fail('A checkpoint cannot execute the tool'),
  };
  const provider = { ...fixture.provider, connect: async () => Option.some(guest) };
  const workId = 'work_test';
  const toolId = ModelToolCallId.make('sevt_result');
  const event = { type: 'user.tool_result', tool_use_id: toolId, content: [{ type: 'text', text: 'saved' }] } as const;
  const original = new Set(objects);

  await prepareInstalledToolCheckpoint({ provider, store, workspace, workId, event });

  const checkpoint = Option.getOrThrow(store.workspace().checkpoint);
  const result = SandboxCheckpointResult.cases.Committed.make({ generation: checkpoint.generation });

  store.finishFileCheckpoint({ purpose: checkpoint.purpose, result });

  const pending = Option.getOrThrow(store.nextInstalledToolResult({ workId }));
  const delivery = { store, workspace, workId, toolId, isAccepted: true };
  const saved = new Set(objects);

  assert.notDeepEqual(saved, original);
  await assert.rejects(reconcileInstalledTool({ ...delivery, resultDigest: 'b'.repeat(64) }), {
    _tag: 'InstalledToolReceiptInvalid',
  });
  assert.deepEqual(objects, saved);
  assert.ok(Option.isSome(store.nextInstalledToolResult({ workId })));

  const resultDigest = pending.purpose.resultDigest;

  await reconcileInstalledTool({ ...delivery, resultDigest, isAccepted: false });
  assert.deepEqual(objects, saved);
  await reconcileInstalledTool({ ...delivery, resultDigest });
  assert.ok(Option.isNone(store.nextInstalledToolResult({ workId })));
  assert.deepEqual(objects, original);
});
