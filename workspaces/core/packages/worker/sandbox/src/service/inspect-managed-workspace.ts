import { SandboxOperationId } from '@mechane/records';
import { AllocationPhase, managedAllocationStore, readInstalledLedger, ReservationPhase } from '@mechane/sandbox-store';
import {
  InstalledWorkspaceInspection,
  SandboxCheckpointObservation,
  SandboxOwner,
  SandboxRecoveryAction,
  SandboxReport,
  SandboxStopPhase,
} from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import { DateTime, Option, Result, Schema } from 'effect';
import { assertRecoveryCheckpointFence } from '../checkpoints/recovery-checkpoint-fence.ts';
import { environmentReport } from '../inspection/environment-report.ts';
import { installedWorkspaceEvidence, recordedMachine, recordedProvider } from '../inspection/installed-workspace.ts';
import { inspectInstalledMachine } from '../providers/inspect-installed-machine.ts';
import type { InspectionEnvironment } from './machine-settings.ts';
import { configuredProvider, installedProviderScope, machineProbe } from './machine-settings.ts';
import { ManagedAllocationInactive } from './managed-machine-controller.ts';

type LedgerInput = { readonly storage: DurableObjectStorage; readonly owner: typeof SandboxOwner.Encoded };
type InspectionInput = LedgerInput & { readonly environment: InspectionEnvironment; readonly name: string };
type ReceiptInput = LedgerInput & { readonly operationId: SandboxOperationId };
type Binding = NonNullable<Awaited<ReturnType<typeof installedBinding>>>;
type Physical = Awaited<ReturnType<typeof inspectInstalledMachine>>;
const UNKNOWN: Readonly<Physical> = { presence: 'unknown', machineObjectId: Option.none() };

async function installedBinding({ storage, owner }: LedgerInput) {
  const allocation = await managedAllocationStore({ storage }).read();

  if (Option.isNone(allocation)) {
    return null;
  }

  const store = readInstalledLedger({ storage });
  const expected = Schema.decodeUnknownSync(SandboxOwner)(owner);
  const capacity = store.capacity();

  if (Option.isNone(capacity)) {
    return null;
  }

  const bound = capacity.value.owner;

  if (bound.isInstalled !== true || bound.workspaceId !== expected.workspaceId || bound.mechId !== expected.mechId) {
    return null;
  }

  const provider = recordedProvider({ store });
  const machineId = recordedMachine({ store });
  const reservation = capacity.value.reservation;
  const latest = store.latestMachine();
  const matches = Option.exists(
    machineId,
    (id) =>
      Option.exists(reservation, (held) => held.machineId === id) &&
      Option.exists(latest, (machine) => machine.id === id),
  );

  return { store, machineId, matches, provider, reservation, allocation: allocation.value };
}

type ReceiptAllocation = LedgerInput & {
  readonly environment: InspectionEnvironment;
  readonly generation: number;
  readonly phases: ReadonlyArray<AllocationPhase>;
};

export async function requireReceiptAllocation(input: ReceiptAllocation): Promise<void> {
  const binding = await installedBinding(input);

  // Release can record an allocation that never ran. Such a ledger cannot establish absence of a saved result.
  if (binding?.allocation.generation !== input.generation || Option.isNone(binding.machineId)) {
    throw new ManagedAllocationInactive();
  }

  const { state, providerScope } = binding.allocation;

  if (
    !input.phases.includes(state) ||
    (providerScope !== undefined && providerScope !== installedProviderScope(input))
  ) {
    throw new ManagedAllocationInactive();
  }
}

type TargetInput = {
  readonly binding: Binding;
  readonly presence: Physical['presence'];
  readonly report: ReturnType<typeof installedWorkspaceEvidence>;
};

function repairTarget({ binding, report, presence }: TargetInput): InstalledWorkspaceObservation['repair'] {
  const { allocation, store, reservation, matches } = binding;

  if (!matches || allocation.state !== AllocationPhase.Releasing || presence !== 'present') {
    return Option.none();
  }

  if (!Option.exists(reservation, (held) => held.phase === ReservationPhase.Held)) {
    return Option.none();
  }

  if (report.isCheckpointing || Option.isSome(store.pendingRecoveryCheckpoint())) {
    return Option.none();
  }

  const { machineId, failedGeneration, committedGeneration } = report;

  if (Option.isNone(machineId) || Option.isNone(failedGeneration) || Option.isNone(report.failedOperationId)) {
    return Option.none();
  }

  if (
    !Option.contains(report.stopPhase, SandboxStopPhase.Failed) ||
    !Option.contains(report.stopAction, SandboxRecoveryAction.RepairWorkspace)
  ) {
    return Option.none();
  }

  const stop = store.latestSandboxStop();
  const retained = Option.flatMap(stop, (receipt) => receipt.generation);

  if (Option.getOrNull(retained) !== Option.getOrNull(committedGeneration)) {
    return Option.none();
  }

  const purpose = { machineId: machineId.value, recoveryGeneration: failedGeneration.value, committedGeneration };
  const verified = Result.try(() => assertRecoveryCheckpointFence({ store, purpose }));

  if (Result.isFailure(verified)) {
    return Option.none();
  }

  return Option.some({ generation: allocation.generation, ...purpose });
}

type PhysicalEvidenceInput = Pick<InspectionInput, 'environment' | 'name'> & { readonly binding: Binding };

async function physicalEvidence({ binding, environment, name }: PhysicalEvidenceInput): Promise<Physical> {
  const { matches, allocation, machineId, provider } = binding;

  if (!matches || Option.isNone(machineId)) {
    return UNKNOWN;
  }

  return await inspectInstalledMachine({
    probe: machineProbe({ environment, name }),
    machineId: machineId.value,
    provider,
    providerScope: Option.fromUndefinedOr(allocation.providerScope),
  });
}

function sameTarget(previous: Binding, current: Binding): boolean {
  return (
    previous.provider === current.provider &&
    previous.matches === current.matches &&
    previous.allocation.state === current.allocation.state &&
    Option.getOrNull(previous.reservation)?.phase === Option.getOrNull(current.reservation)?.phase &&
    previous.allocation.generation === current.allocation.generation &&
    previous.allocation.providerScope === current.allocation.providerScope &&
    Option.getOrNull(previous.machineId) === Option.getOrNull(current.machineId) &&
    Option.getOrNull(previous.reservation)?.reservationId === Option.getOrNull(current.reservation)?.reservationId
  );
}

function portableEvidence(binding: Binding, name: string): Pick<InstalledWorkspaceObservation, 'portable'> {
  const manifest = Option.flatMap(binding.store.workspace().head, (head) => head.manifestSha256);

  if (Option.isNone(manifest)) {
    return {};
  }

  const field = InstalledWorkspaceInspection.fields.observation.fields.portable;
  const decoded = Schema.decodeUnknownResult(field)({ sandboxObjectId: name, manifestSha256: manifest.value });

  if (Result.isFailure(decoded)) {
    return {};
  }

  return { portable: decoded.success };
}

export async function inspectManagedWorkspace(
  input: InspectionInput,
): Promise<typeof InstalledWorkspaceInspection.Encoded | null> {
  const previous = await installedBinding(input);

  if (previous === null) {
    return null;
  }

  const physical = await physicalEvidence({ binding: previous, environment: input.environment, name: input.name });
  const observedAt = DateTime.nowUnsafe();
  const binding = await installedBinding(input);

  if (binding === null || !sameTarget(previous, binding)) {
    return null;
  }

  const { store, allocation } = binding;
  const report = installedWorkspaceEvidence({ store });
  const repair = repairTarget({ binding, report, presence: physical.presence });
  const configured = configuredProvider(input);
  const observation = {
    ...report,
    ...physical,
    ...configured,
    ...portableEvidence(binding, input.name),
    observedAt,
    generation: allocation.generation,
    repair,
  };
  const saved = store.savedCalls();

  return Schema.encodeSync(InstalledWorkspaceInspection)({ observation, saved });
}

export async function readManagedReport(input: LedgerInput): Promise<typeof SandboxReport.Encoded | null> {
  const binding = await installedBinding(input);

  if (binding === null) {
    return null;
  }

  const report = environmentReport({ store: binding.store, providerName: binding.provider });

  return Schema.encodeSync(SandboxReport)(report);
}

export async function readManagedRepair(input: ReceiptInput): Promise<typeof SandboxCheckpointObservation.Encoded> {
  const binding = await installedBinding(input);

  if (binding === null) {
    return null;
  }

  const operationId = Schema.decodeUnknownSync(SandboxOperationId)(input.operationId);
  const result = binding.store.recoveryCheckpointResult({ operationId });

  return Schema.encodeSync(SandboxCheckpointObservation)(result);
}
