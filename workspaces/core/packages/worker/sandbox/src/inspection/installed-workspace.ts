import { BackgroundWork } from '@mechane/sandbox-store';
import type { InstalledLedger } from '@mechane/sandbox-store';
import { installedRepairReceipt, InstalledWorkspaceObservation } from '@mechane/sandbox-wire';
import type { SandboxReport } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { environmentReport } from './environment-report.ts';
import { failedTransfer } from './failed-transfer.ts';

type ObservedStop = Pick<
  InstalledWorkspaceObservation,
  'stopPhase' | 'stopAction' | 'stopOrigin' | 'stopRequestedAt' | 'stopUpdatedAt' | 'stopOperationId'
>;
type RecordedEvidence = Omit<
  InstalledWorkspaceObservation,
  | 'presence'
  | 'machineObjectId'
  | 'portable'
  | 'observedAt'
  | 'configuredApplicationName'
  | 'configuredSandboxNamespaceId'
  | 'configuredMachineNamespaceId'
  | 'repair'
  | 'generation'
>;
type Recorded = { readonly store: InstalledLedger };

export function recordedProvider({ store }: Recorded): InstalledWorkspaceObservation['provider'] {
  const value = Option.getOrNull(store.workspace().provider);
  const provider = Schema.decodeUnknownResult(InstalledWorkspaceObservation.fields.provider)(value);

  return Result.getOrElse(provider, () => 'unknown' as const);
}

export function recordedMachine({ store }: Recorded): InstalledWorkspaceObservation['machineId'] {
  const { recovery } = store.workspace();
  const previous = Option.map(recovery, ({ machineId }) => machineId);

  return Option.orElse(previous, () => Option.map(store.latestMachine(), ({ id }) => id));
}

type Machine = Recorded & Pick<InstalledWorkspaceObservation, 'machineId'>;

function latestRepair({ store, machineId }: Machine): InstalledWorkspaceObservation['latestRepair'] {
  const repair = store.latestRepair();

  if (Option.isNone(repair) || !Option.contains(machineId, repair.value.purpose.machineId)) {
    return Option.none();
  }

  const { purpose, result } = repair.value;

  return installedRepairReceipt({ operationId: purpose.operationId, result });
}

function stopEvidence({ stop }: Pick<SandboxReport['environment'], 'stop'>): ObservedStop {
  return {
    stopPhase: Option.map(stop, (receipt) => receipt.phase),
    stopAction: Option.map(stop, (receipt) => receipt.recoveryAction),
    stopOrigin: Option.flatMap(stop, (receipt) => Option.fromUndefinedOr(receipt.origin)),
    stopRequestedAt: Option.flatMap(stop, (receipt) => receipt.requestedAt),
    stopUpdatedAt: Option.map(stop, (receipt) => receipt.updatedAt),
    stopOperationId: Option.map(stop, (receipt) => receipt.operationId),
  };
}

/** Read only durable evidence. In particular, a lost machine pointer cannot prove provider absence. */
export function installedWorkspaceEvidence({ store }: Recorded): RecordedEvidence {
  const provider = recordedProvider({ store });
  const report = environmentReport({ store, providerName: provider });
  const { committedGeneration, durability, recovery, stop, startup, lastStartupFailure } = report.environment;
  const machineId = recordedMachine({ store });
  const admission = Option.flatMap(machineId, (id) => store.installedMachineRecovery({ machineId: id }));
  const admittedGeneration = Option.flatMap(admission, (record) => record.generation);
  const isMatchingHead = Option.getOrNull(admittedGeneration) === Option.getOrNull(committedGeneration);
  const failure = failedTransfer({ store, stop, recovery });
  const pending = store.workspace().checkpoint;

  return {
    provider,
    machineId,
    status: report.status,
    phase: report.phase,
    startupPhase: Option.map(startup, (record) => record.progress.phase),
    lastStartupFailure: Option.map(lastStartupFailure, (record) => record.code),
    isCheckpointing: Option.isSome(pending),
    hasSaveFailure: Option.isSome(durability?.lastError ?? Option.none()),
    hasActiveWork: BackgroundWork.guards.Active(store.fileCheckpointWork()),
    isLossRecoveryQualified: Option.isSome(admission) && isMatchingHead,
    baselineGeneration: durability?.lastSave?.baselineGeneration ?? Option.none(),
    committedGeneration,
    capturedAt: durability?.capturedAt ?? Option.none(),
    failedGeneration: Option.map(recovery, ({ generation }) => generation),
    ...stopEvidence({ stop }),
    ...failure,
    checkpointPurpose: Option.orElse(failure.checkpointPurpose, () =>
      Option.map(pending, (value) => value.purpose._tag),
    ),
    latestRepair: latestRepair({ store, machineId }),
  };
}
