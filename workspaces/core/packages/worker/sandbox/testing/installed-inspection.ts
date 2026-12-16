import { MachineId, MechId, RecordId, WorkspaceId } from '@mechane/records';
import {
  AllocationPhase,
  FileCheckpointPurpose,
  FileCheckpointResult,
  managedAllocationStore,
  ReservationPhase,
} from '@mechane/sandbox-store';
import type { SandboxStore } from '@mechane/sandbox-store';
import { SandboxRecoveryAction, SandboxStopOrigin, SandboxStopPhase } from '@mechane/sandbox-wire';
import { DateTime, Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inspectManagedWorkspace, requireReceiptAllocation } from '../src/service/inspect-managed-workspace.ts';
import { installedProviderScope } from '../src/service/machine-settings.ts';
import { requestSandboxStop } from '../src/workspace/request-sandbox-stop.ts';
import { sqliteStore } from './store/sqlite-store.ts';

const machineId = MachineId.make('d59354ae-4ab0-43b1-a2ba-e1ef281f4709');
const generation = RecordId.make('b069f632-7b10-4e16-8fca-126dd5b229ff');
const head = RecordId.make('10286748-5ffb-46f9-8d37-cf9739da9cda');
const owner = { workspaceId: WorkspaceId.make(head), mechId: MechId.make(generation) } as const;
const digest = 'e'.repeat(64);
const sandboxObjectId = 'a'.repeat(64);
const manifestSha256 = 'b'.repeat(64);

function failedDrain(store: SandboxStore, recorded: RecordId, manifest: Option.Option<string> = Option.none()) {
  const now = DateTime.nowUnsafe();
  const reservation = Option.some({ reservationId: 1, machineId, phase: ReservationPhase.Held });
  store.bindCapacity({ owner: { ...owner, isInstalled: true }, reservation });
  store.bindProvider({ provider: 'container' });
  store.openMachine({ machineId, now });
  store.readyMachine({ machineId, now });
  store.commitWorkspace({
    generation: head,
    parent: Option.none(),
    archive: { bytes: 1, parts: 1, sha256: digest },
    manifestSha256: manifest,
    capturedAt: Option.some(now),
    capturedMachineId: Option.some(machineId),
    capturedSequence: Option.none(),
    shouldClearRecovery: false,
  });
  const receipt = requestSandboxStop({ store, origin: SandboxStopOrigin.Explicit });
  const operationId = receipt.operationId;
  const purpose = FileCheckpointPurpose.cases.Drain.make({ operationId, machineId });
  store.claimFileCheckpoint({ purpose, now });
  const metadata = {
    operationId,
    generation: recorded,
    phase: 'response_body',
    path: 'private/path',
    stepElapsedMs: 1.5,
  };
  const reason = 'workspace transfer ' + JSON.stringify(metadata) + ': tar: /private/canary: Permission denied';
  store.finishFileCheckpoint({ purpose, result: FileCheckpointResult.cases.Failed.make({ reason }) });
  store.clearMachineDrain({ machineId });
  store.recoverWorkspace({ generation, machineId, reason });
  store.saveSandboxStop({
    ...receipt,
    phase: SandboxStopPhase.Failed,
    recoveryAction: SandboxRecoveryAction.RepairWorkspace,
    lastError: Option.some(reason),
  });
  return operationId;
}

function provider() {
  const observed = { isAbsent: false, probes: 0 };
  function idFromName(): DurableObjectId {
    return { toString: () => digest, equals: (other) => other.toString() === digest };
  }
  const machine = {
    id: idFromName(),
    isAbsent: async () => {
      observed.probes += 1;
      return observed.isAbsent;
    },
    confirmsIdentity: async (request: { readonly machineId: string }) => request.machineId === machineId,
  };
  const environment = {
    MECHANE_SANDBOX_PROVIDER: 'container',
    MECHANE_ORIGIN: 'https://service.example.invalid',
    MECHANE_CONTAINER_APPLICATION_NAME: 'sample',
    MACHINES: {
      idFromName,
      getExisting: () => machine,
      get: () => assert.fail('Use the existing machine when supported'),
    },
    SANDBOXES: { idFromName },
  };
  return { environment, observed };
}

void test('installed inspection reads the original failed drain without writes and requires a scoped absence', async (context) => {
  const db = sqliteStore();
  context.after(db.close);
  const { store } = db;
  await db.usingStorage(async (storage) => {
    const { environment, observed } = provider();
    const input = { owner, storage, environment, name: sandboxObjectId };
    assert.equal(await inspectManagedWorkspace(input), null);
    const allocation = managedAllocationStore({ storage });
    const held = { generation: 1, state: AllocationPhase.Releasing } as const;
    await allocation.save(held);
    const operationId = failedDrain(store, generation, Option.some(manifestSha256));
    db.readOnly();
    const neighbor = { ...owner, mechId: MechId.make(head) };
    assert.equal(await inspectManagedWorkspace({ ...input, owner: neighbor }), null);
    assert.equal(observed.probes, 0);
    const report = await inspectManagedWorkspace(input);
    assert.deepEqual(report?.observation.repair, {
      generation: 1,
      machineId,
      recoveryGeneration: generation,
      committedGeneration: head,
    });
    assert.equal(report?.observation.failureClass, 'permission');
    assert.equal(report?.observation.failedOperationId, operationId);
    assert.deepEqual(report?.observation.portable, { sandboxObjectId, manifestSha256 });
    assert.doesNotMatch(JSON.stringify(report), /private/u);
    observed.isAbsent = true;
    const legacy = await inspectManagedWorkspace(input);
    assert.equal(legacy?.observation.presence, 'unknown');
    assert.equal(legacy?.observation.repair, null);
    const providerScope = installedProviderScope({ environment });
    assert.ok(providerScope);
    await allocation.save({ ...held, providerScope });
    const scoped = await inspectManagedWorkspace(input);
    assert.equal(scoped?.observation.presence, 'absent');
    assert.equal(scoped?.observation.repair, null);
  });
});

void test('a conflicting failed generation cannot authorize a repair', async (context) => {
  const db = sqliteStore();
  context.after(db.close);
  const { store } = db;
  await db.usingStorage(async (storage) => {
    const { environment } = provider();
    await managedAllocationStore({ storage }).save({ generation: 1, state: AllocationPhase.Releasing });
    failedDrain(store, head);
    db.readOnly();
    const report = await inspectManagedWorkspace({ owner, storage, environment, name: sandboxObjectId });
    assert.equal(report?.observation.presence, 'present');
    assert.equal(report?.observation.portable, undefined);
    assert.equal(report?.observation.failedOperationId, null);
    assert.equal(report?.observation.repair, null);
  });
});

void test('receipt recovery requires the original released machine ledger without contacting compute', async (context) => {
  const db = sqliteStore();
  context.after(db.close);
  const { environment, observed } = provider();
  const providerScope = installedProviderScope({ environment });
  assert.ok(providerScope);

  await db.usingStorage(async (storage) => {
    const allocation = managedAllocationStore({ storage });
    const input = { owner, storage, environment, generation: 1, phases: [AllocationPhase.Released] };
    const inactive = { _tag: 'ManagedAllocationInactive' };
    const released = { generation: input.generation, state: AllocationPhase.Released, providerScope } as const;

    await allocation.save(released);
    db.store.bindCapacity({ owner: { ...owner, isInstalled: true }, reservation: Option.none() });
    await assert.rejects(requireReceiptAllocation(input), inactive);

    const now = DateTime.nowUnsafe();
    db.store.openMachine({ machineId, now });
    db.store.readyMachine({ machineId, now });
    db.readOnly();
    await assert.rejects(requireReceiptAllocation({ ...input, generation: 2 }), inactive);
    await assert.rejects(requireReceiptAllocation({ ...input, phases: [AllocationPhase.Active] }), inactive);
    await allocation.save({ ...released, providerScope: digest });
    await assert.rejects(requireReceiptAllocation(input), inactive);
    await allocation.save(released);
    await requireReceiptAllocation(input);
    assert.equal(observed.probes, 0);
  });
});
