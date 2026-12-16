import { RecordId, SandboxOperationId } from '@mechane/records';
import { FileCheckpointPurpose, FileCheckpointResult } from '@mechane/sandbox-store';
import type { InstalledLedger, WorkspaceRecovery } from '@mechane/sandbox-store';
import { CheckpointFailureClass, WorkspaceTransferPhase } from '@mechane/sandbox-wire';
import type { InstalledWorkspaceObservation, SandboxStopReceipt } from '@mechane/sandbox-wire';
import { Duration, Option, Result, Schema } from 'effect';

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

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Metadata = Schema.fromJsonString(
  Schema.Struct({
    operationId: SandboxOperationId,
    generation: RecordId,
    phase: Schema.Enum(WorkspaceTransferPhase),
    failureClass: Schema.optionalKey(Schema.Enum(CheckpointFailureClass)),
    part: Schema.optionalKey(Count),
    bytes: Schema.optionalKey(Count),
    retries: Schema.optionalKey(Count),
    stepElapsedMs: Schema.optionalKey(Schema.DurationFromMillis),
  }),
);

const TRANSFER = /^workspace transfer (\{[^{}]+\}): ([\s\S]*)$/u;
const LIMIT =
  /^workspace (uncompressed tar stream|compressed gzip archive) reached (\d+) bytes, exceeding its \d+ byte limit/u;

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

const LEGACY_FAILURES: ReadonlyArray<readonly [RegExp, CheckpointFailureClass]> = [
  [/\b(EACCES|EPERM|Permission denied|Operation not permitted)\b/u, CheckpointFailureClass.Permission],
  [/\b(ENOSPC|EDQUOT|No space left on device|Disk quota exceeded)\b/u, CheckpointFailureClass.StagingDisk],
  [/\b(Cannot (?:open|read|stat)|Read error|File removed before we read it)\b/iu, CheckpointFailureClass.Unreadable],
  [/^workspace processes did not pause before checkpoint$/u, CheckpointFailureClass.WriterFreeze],
  [
    /^(?:another workspace generation owns the guest fence|workspace generation (?:was released|already names another operation))$/u,
    CheckpointFailureClass.GenerationConflict,
  ],
  [
    /^(?:workspace archive exceeded its deadline|file checkpoint exceeded its deadline|TimeoutError:)/u,
    CheckpointFailureClass.Timeout,
  ],
  [/^workspace checkpoint has no lease$/u, CheckpointFailureClass.GuestRefusal],
];

function classifyLegacy(reason: string, phase: WorkspaceTransferPhase): CheckpointFailureClass {
  for (const [pattern, code] of LEGACY_FAILURES) {
    if (pattern.test(reason)) {
      return code;
    }
  }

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

function failureClassification(
  reason: string,
  metadata: typeof Metadata.Type,
): Pick<Failure, 'failureBytes' | 'failureClass'> {
  const limit = LIMIT.exec(reason);

  if (limit !== null) {
    const bytes = Schema.decodeUnknownResult(Count)(Number(limit[2]));
    const failureClass =
      limit[1] === 'uncompressed tar stream' ? CheckpointFailureClass.TarLimit : CheckpointFailureClass.GzipLimit;

    return { failureClass: Option.some(failureClass), failureBytes: Result.getSuccess(bytes) };
  }

  const failureClass = metadata.failureClass ?? classifyLegacy(reason, metadata.phase);

  return { failureClass: Option.some(failureClass), failureBytes: Option.fromUndefinedOr(metadata.bytes) };
}

type DetailsInput = {
  readonly reason: string;
  readonly metadata: typeof Metadata.Type;
  readonly purpose: FileCheckpointPurpose;
};

function failureDetails({ reason, metadata, purpose }: DetailsInput): Failure {
  return {
    failedOperationId: Option.some(metadata.operationId),
    checkpointPurpose: Option.some(purpose._tag),
    ...failureClassification(reason, metadata),
    failurePhase: Option.some(metadata.phase),
    failurePart: Option.fromUndefinedOr(metadata.part),
    failureRetries: Option.fromUndefinedOr(metadata.retries),
    failureElapsedMs: Option.map(Option.fromUndefinedOr(metadata.stepElapsedMs), (value) =>
      Math.round(Duration.toMillis(value)),
    ),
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
