import { FileCheckpointPurpose, FileCheckpointResult } from '@mechane/sandbox-store';
import type { InstalledLedger, WorkspaceRecovery } from '@mechane/sandbox-store';
import {
  CheckpointFailureClass,
  CheckpointFailureMetadata,
  classifyGuestFailure,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation, SandboxStopReceipt } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';

type Failure = Pick<
  InstalledWorkspaceObservation,
  | 'failedOperationId'
  | 'failureClass'
  | 'failurePhase'
  | 'failurePart'
  | 'failureRetries'
  | 'failureBytes'
  | 'failureElapsedMs'
  | 'checkpointPurpose'
>;

type TransferInput = {
  readonly store: Pick<InstalledLedger, 'readFileCheckpoint'>;
  readonly recovery: Option.Option<WorkspaceRecovery>;
  readonly stop: Option.Option<SandboxStopReceipt>;
};

const Metadata = Schema.fromJsonString(CheckpointFailureMetadata);
const TRANSFER = /^workspace transfer (\{[^{}]+\}): ([\s\S]*)$/u;
const UNKNOWN: Readonly<Failure> = {
  failedOperationId: Option.none(),
  checkpointPurpose: Option.none(),
  failureClass: Option.none(),
  failurePhase: Option.none(),
  failurePart: Option.none(),
  failureRetries: Option.none(),
  failureBytes: Option.none(),
  failureElapsedMs: Option.none(),
};

function classifyLegacy(phase: WorkspaceTransferPhase): CheckpointFailureClass {
  switch (phase) {
    case WorkspaceTransferPhase.Request:
      return CheckpointFailureClass.Transport;
    case WorkspaceTransferPhase.Manifest:
      return CheckpointFailureClass.Manifest;
    case WorkspaceTransferPhase.Parts:
      return CheckpointFailureClass.Upload;
    case WorkspaceTransferPhase.Archive:
    case WorkspaceTransferPhase.ResponseBody:
      return CheckpointFailureClass.Unknown;
  }
}

type DetailsInput = {
  readonly reason: string;
  readonly metadata: CheckpointFailureMetadata;
  readonly purpose: FileCheckpointPurpose;
};

function failureDetails({ reason, metadata, purpose }: DetailsInput): Failure {
  const classified = classifyGuestFailure({ reason });
  const legacy = Option.getOrUndefined(classified);
  const failureClass = metadata.failureClass ?? legacy?.failureClass ?? classifyLegacy(metadata.phase);
  const failureBytes = Option.fromUndefinedOr(metadata.bytes ?? legacy?.bytes ?? metadata.archiveBytes);

  return {
    failedOperationId: Option.some(metadata.operationId),
    checkpointPurpose: Option.some(purpose._tag),
    failureClass: Option.some(failureClass),
    failureBytes,
    failurePhase: Option.some(metadata.phase),
    failurePart: Option.fromUndefinedOr(metadata.part),
    failureRetries: Option.fromUndefinedOr(metadata.retries),
    failureElapsedMs: Option.map(Option.fromUndefinedOr(metadata.guestElapsedMs ?? metadata.stepElapsedMs), Math.round),
  };
}

/** The drain receipt must agree with the retained failure. A later stop may refer to a different checkpoint. */
export function failedTransfer({ store, stop, recovery }: TransferInput): Failure {
  if (Option.isNone(recovery)) {
    return UNKNOWN;
  }

  const { machineId, generation, reason } = recovery.value;
  const unknown = { ...UNKNOWN, failureClass: Option.some(CheckpointFailureClass.Unknown) };

  if (Option.isNone(stop) || !Option.contains(stop.value.machineId, machineId)) {
    return unknown;
  }

  const operationId = stop.value.drainOperationId ?? stop.value.operationId;
  const purpose = FileCheckpointPurpose.cases.Drain.make({ machineId, operationId });
  const operation = store.readFileCheckpoint({ purpose });

  if (Option.isNone(operation)) {
    return unknown;
  }

  const { result, purpose: saved } = operation.value;
  const matched = Option.exists(
    saved,
    (value) =>
      FileCheckpointPurpose.guards.Drain(value) && value.machineId === machineId && value.operationId === operationId,
  );

  if (!matched || !FileCheckpointResult.guards.Failed(result) || result.reason !== reason) {
    return unknown;
  }

  const [, document, diagnostic] = TRANSFER.exec(reason) ?? [];
  const decoded = Schema.decodeUnknownResult(Metadata)(document);

  if (
    Result.isFailure(decoded) ||
    decoded.success.generation !== generation ||
    decoded.success.operationId !== operationId
  ) {
    return unknown;
  }

  return failureDetails({ reason: diagnostic ?? '', metadata: decoded.success, purpose });
}
