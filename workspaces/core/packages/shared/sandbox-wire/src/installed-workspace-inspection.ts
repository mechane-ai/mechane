import { SandboxProvider } from '@mechane/deployment';
import { MachineId, ModelToolCallId, RecordId, SandboxOperationId, SHA256_PATTERN } from '@mechane/records';
import { Option, Schema } from 'effect';
import { CheckpointFailureClass, WorkspaceTransferPhase } from './checkpoint-failure.ts';
import type { SandboxCheckpointResult } from './checkpoint.ts';
import { SandboxRecoveryAction, SandboxStopOrigin, SandboxStopPhase } from './environment-state.ts';
import { InstalledCheckpointRepair } from './installed-computer.ts';
import { SandboxPhase } from './internal-maintenance.ts';
import { MachineObjectId, ManagedWorkerAllocation, ManagedWorkerClaim } from './managed-work.ts';
import { StartupFailure, StartupPhase } from './startup.ts';

const Generation = Schema.OptionFromNullOr(RecordId);
const Operation = Schema.OptionFromNullOr(SandboxOperationId);
const Timestamp = Schema.OptionFromNullOr(Schema.DateTimeUtcFromString);
const Amount = Schema.OptionFromNullOr(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)));
const Namespace = Schema.OptionFromNullOr(Schema.String.check(Schema.isPattern(SHA256_PATTERN)));
const SandboxObjectId = Schema.String.check(Schema.isPattern(SHA256_PATTERN)).pipe(Schema.brand('SandboxObjectId'));

const RepairStatus = { Pending: 'pending', Committed: 'committed', Failed: 'failed' } as const;
const Status = {
  Empty: 'empty',
  Starting: 'starting',
  Ready: 'ready',
  Sleeping: 'sleeping',
  RecoveryRequired: 'recovery_required',
} as const;
const Provider = { ...SandboxProvider, Unknown: 'unknown' } as const;
const Presence = { Present: 'present', Absent: 'absent', Unknown: 'unknown' } as const;
const CheckpointPurpose = {
  Drain: 'Drain',
  InstalledTool: 'InstalledTool',
  Automatic: 'Automatic',
  Activation: 'Activation',
  Recovery: 'Recovery',
  Maintenance: 'Maintenance',
} as const;

export const InstalledRepairReceipt = Schema.Struct({
  operationId: SandboxOperationId,
  status: Schema.Enum(RepairStatus),
  committedGeneration: Generation,
});

export type InstalledRepairReceipt = typeof InstalledRepairReceipt.Type;

type RepairObservation = { readonly operationId: SandboxOperationId; readonly result: SandboxCheckpointResult };

/** A failed checkpoint may carry guest text. Both inspection and operation lookup expose only its disposition. */
export function installedRepairReceipt({
  operationId,
  result,
}: RepairObservation): Option.Option<InstalledRepairReceipt> {
  switch (result._tag) {
    case 'Pending':
      return Option.some({ operationId, status: RepairStatus.Pending, committedGeneration: Option.none() });
    case 'Committed':
      return Option.some({
        operationId,
        status: RepairStatus.Committed,
        committedGeneration: Option.some(result.generation),
      });
    case 'Failed':
      return Option.some({ operationId, status: RepairStatus.Failed, committedGeneration: Option.none() });
    case 'Unallocated':
      return Option.none();
  }
}

export const InstalledWorkspaceObservation = Schema.Struct({
  generation: ManagedWorkerAllocation.fields.generation,
  status: Schema.Enum(Status),
  phase: Schema.Enum(SandboxPhase),
  startupPhase: Schema.OptionFromNullOr(Schema.Enum(StartupPhase)),
  lastStartupFailure: Schema.OptionFromNullOr(Schema.Enum(StartupFailure)),
  stopPhase: Schema.OptionFromNullOr(Schema.Enum(SandboxStopPhase)),
  isCheckpointing: Schema.Boolean,
  hasSaveFailure: Schema.Boolean,
  provider: Schema.Enum(Provider),
  configuredApplicationName: Schema.OptionFromNullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z0-9_-]{1,128}$/u))),
  configuredMachineNamespaceId: Namespace,
  configuredSandboxNamespaceId: Namespace,
  machineObjectId: Schema.OptionFromNullOr(MachineObjectId),
  machineId: Schema.OptionFromNullOr(MachineId),
  presence: Schema.Enum(Presence),
  observedAt: Schema.DateTimeUtcFromString,
  isLossRecoveryQualified: Schema.Boolean,
  baselineGeneration: Generation,
  committedGeneration: Generation,
  portable: Schema.optionalKey(
    Schema.Struct({
      sandboxObjectId: SandboxObjectId,
      manifestSha256: Schema.String.check(Schema.isPattern(SHA256_PATTERN)),
    }),
  ),
  capturedAt: Timestamp,
  failedGeneration: Generation,
  failedOperationId: Operation,
  failurePhase: Schema.OptionFromNullOr(Schema.Enum(WorkspaceTransferPhase)),
  failureClass: Schema.OptionFromNullOr(Schema.Enum(CheckpointFailureClass)),
  failureRetries: Amount,
  failureBytes: Amount,
  failureElapsedMs: Amount,
  failurePart: Amount,
  checkpointPurpose: Schema.OptionFromNullOr(Schema.Enum(CheckpointPurpose)),
  stopOperationId: Operation,
  stopRequestedAt: Timestamp,
  stopUpdatedAt: Timestamp,
  stopAction: Schema.OptionFromNullOr(Schema.Enum(SandboxRecoveryAction)),
  stopOrigin: Schema.OptionFromNullOr(Schema.Enum(SandboxStopOrigin)),
  hasActiveWork: Schema.Boolean,
  repair: Schema.OptionFromNullOr(InstalledCheckpointRepair),
  latestRepair: Schema.OptionFromNullOr(InstalledRepairReceipt),
});

export type InstalledWorkspaceObservation = typeof InstalledWorkspaceObservation.Type;

const SavedCall = Schema.Struct({ workId: ManagedWorkerClaim.fields.workId, toolUseId: ModelToolCallId });

/** Only the server can join saved calls with the original work. Identifiers stay out of the Console projection. */
export const InstalledWorkspaceInspection = Schema.Struct({
  observation: InstalledWorkspaceObservation,
  saved: Schema.Struct({ pairs: Schema.Array(SavedCall), hasMore: Schema.Boolean }),
});
