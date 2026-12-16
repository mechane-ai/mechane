import { Bytes, HttpHeader, MachineId, RecordId } from '@mechane/records';
import type { WorkspaceCheckpoint } from '@mechane/sandbox-store';
import { checkpointSaveSummary, WORKSPACE_ARCHIVE_MAX_BYTES, WORKSPACE_MAX_BYTES } from '@mechane/sandbox-wire';
import type {
  CheckpointFailureClass,
  CheckpointFailureMetadata,
  ExecutionId,
  NativeSnapshotCapture,
  SandboxArchive,
  WorkspaceStep,
} from '@mechane/sandbox-wire';
import { safeCloudflareRay, safeFailureLocation } from '@mechane/utilities';
import { DateTime, Duration, Option, Result, Schema } from 'effect';

type FailureInput = { readonly cause: unknown };
const FAILURE_NAMES: ReadonlySet<string> = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError']);
const FAILURE_FILES: ReadonlySet<string> = new Set(['worker', 'worker.js', 'worker.mjs', 'index.js']);

type RestoreTiming = {
  readonly machineId: MachineId;
  readonly generation: RecordId;
  readonly startedAt: DateTime.Utc;
  readonly elapsed: Duration.Duration;
};

type RestoreStageTiming = RestoreTiming & { readonly stage: 'provider' | 'health' | 'manifest' | 'copy' };
type RestoreAdmissionTiming = RestoreTiming & { readonly executionId: ExecutionId };
type CacheSavedInput = { readonly machineId: MachineId; readonly bytes: number; readonly elapsed: Duration.Duration };
type CacheFailedInput = { readonly machineId: MachineId; readonly status: NativeSnapshotCapture['status'] };

export type WorkspaceTransferFailurePhase = 'fetch' | 'http' | 'body' | 'decode';

type WorkspaceTransferFailureInput = {
  readonly machineId: MachineId;
  readonly generation: RecordId;
  readonly step: WorkspaceStep;
  readonly part: Option.Option<number>;
  readonly phase: WorkspaceTransferFailurePhase;
  readonly response: Option.Option<Response>;
  readonly elapsed: Duration.Duration;
};

/** Transfer errors can contain private guest text; report only the boundary's known metadata. */
export function writeWorkspaceTransferFailure({
  machineId,
  generation,
  step,
  part,
  phase,
  response,
  elapsed,
}: WorkspaceTransferFailureInput): void {
  const written = Result.try(() => {
    if (!Schema.is(MachineId)(machineId) || !Schema.is(RecordId)(generation)) {
      return;
    }

    const status = Option.map(response, (value) => value.status);

    const ray = Option.flatMap(response, (value) => {
      const header = value.headers.get(HttpHeader.CloudflareRay);

      return Option.fromNullishOr(header);
    });

    const cloudflareRay = safeCloudflareRay({ ray });
    const elapsedMs = Duration.toMillis(elapsed);
    const recordedPart = Option.getOrUndefined(part);
    const recordedStatus = Option.getOrUndefined(status);
    const recordedRay = Option.getOrUndefined(cloudflareRay);

    const line = JSON.stringify({
      event: 'sandbox.workspace_transfer_failed',
      machineId,
      generation,
      step,
      part: recordedPart,
      phase,
      status: recordedStatus,
      cloudflareRay: recordedRay,
      elapsedMs,
    });

    console.error(line);
  });

  // Reporting must preserve the original transfer failure.
  Result.getOrElse(written, () => undefined);
}

type CheckpointCommittedInput = { readonly checkpoint: WorkspaceCheckpoint; readonly archive: SandboxArchive };

export type CheckpointFailureDiagnostic = CheckpointFailureMetadata & {
  readonly purpose: WorkspaceCheckpoint['purpose']['_tag'];
  readonly failureClass: CheckpointFailureClass;
  readonly cursor: number;
};

type CheckpointFailureInput = { readonly machineId: MachineId; readonly details: CheckpointFailureDiagnostic };

export function writeCheckpointFailure({ machineId, details }: CheckpointFailureInput): void {
  const written = Result.try(() => {
    const line = JSON.stringify({ event: 'sandbox.checkpoint_failed', machineId, ...details });

    console.error(line);
  });

  Result.getOrElse(written, () => undefined);
}

export function writeCheckpointCommitted({ checkpoint, archive }: CheckpointCommittedInput): void {
  const { machineId, generation, startedAt, purpose } = checkpoint;
  const { mode, bytes, parts, baselineGeneration } = checkpointSaveSummary({ archive });
  const now = DateTime.nowUnsafe();
  const elapsed = DateTime.distance(startedAt, now);
  const elapsedMs = Duration.toMillis(elapsed);
  const baseline = Option.getOrNull(baselineGeneration);

  const line = JSON.stringify({
    event: 'sandbox.checkpoint_committed',
    machineId,
    generation,
    purpose: purpose._tag,
    mode,
    bytes,
    parts,
    baselineGeneration: baseline,
    elapsedMs,
  });

  console.log(line);
}

export function writeWorkspaceCacheSaved({ machineId, bytes, elapsed }: CacheSavedInput): void {
  const elapsedMs = Duration.toMillis(elapsed);
  const line = JSON.stringify({ event: 'sandbox.workspace_cache_saved', machineId, bytes, elapsedMs });

  console.log(line);
}

export function writeWorkspaceCacheFailed({ machineId, status }: CacheFailedInput): void {
  const line = JSON.stringify({ event: 'sandbox.workspace_cache_failed', machineId, status });

  console.warn(line);
}

export function writeRestoreStageTiming({
  stage,
  machineId,
  generation,
  startedAt,
  elapsed,
}: RestoreStageTiming): void {
  const startedAtMs = DateTime.toEpochMillis(startedAt);
  const elapsedMs = Duration.toMillis(elapsed);
  const line = JSON.stringify({ event: 'sandbox.restore_stage', stage, machineId, generation, startedAtMs, elapsedMs });

  console.log(line);
}

export function writeRestoreAdmissionTiming({
  executionId,
  machineId,
  generation,
  startedAt,
  elapsed,
}: RestoreAdmissionTiming): void {
  if (!Schema.is(RecordId)(executionId)) {
    return;
  }

  const startedAtMs = DateTime.toEpochMillis(startedAt);
  const elapsedMs = Duration.toMillis(elapsed);

  const line = JSON.stringify({
    event: 'sandbox.restore_admission',
    executionId,
    machineId,
    generation,
    startedAtMs,
    elapsedMs,
  });

  console.log(line);
}

export const RecoveryAlarmStatus = {
  OwnershipUnverified: 'ownership_unverified',
  RenewalUnknown: 'renewal_unknown',
  GuestUnavailable: 'guest_unavailable',
  ProviderConnected: 'provider_connected',
} as const;

type RecoveryAlarmInput = {
  readonly machineId: MachineId;
  readonly status: (typeof RecoveryAlarmStatus)[keyof typeof RecoveryAlarmStatus];
};

/** A container connection refreshes inactivity without checking guest health or saved files. */
export function writeRecoveryAlarm({ machineId, status }: RecoveryAlarmInput): void {
  const written = Result.try(() => {
    if (!Schema.is(MachineId)(machineId)) {
      return;
    }

    const line = JSON.stringify({ event: 'sandbox.recovery_alarm', machineId, status });

    if (status === RecoveryAlarmStatus.ProviderConnected) {
      console.log(line);

      return;
    }

    console.warn(line);
  });

  Result.getOrElse(written, () => undefined);
}

/** Background observation failure remains visible while idle retirement and durable callback retries continue. */
export function writeBackgroundObservationFailure(): void {
  console.error('Sandbox background observation failed');
}

/** Safe stack locations survive RPC, without exposing exception messages, command output, or submitted credentials. */
export function writeSandboxFailure({ cause }: FailureInput): void {
  const location = safeFailureLocation({ cause, allowedNames: FAILURE_NAMES, allowedFiles: FAILURE_FILES });

  console.error('Sandbox operation failed', location);
}

type CaptureInput = CheckpointCommittedInput & { readonly response: Response };

const DECIMAL_BYTES = /^(?:0|[1-9][0-9]{0,9})$/u;

function measuredBytes(response: Response, name: HttpHeader): Option.Option<Bytes> {
  const value = response.headers.get(name);

  if (value === null || !DECIMAL_BYTES.test(value)) {
    return Option.none();
  }

  const count = Number(value);

  if (Schema.is(Bytes)(count) && count <= WORKSPACE_MAX_BYTES) {
    return Option.some(count);
  }

  return Option.none();
}

/** Report the guest capture separately from its later commit. A differential's inventory estimates the whole home. */
export function writeArchiveCapture({ checkpoint, archive, response }: CaptureInput): void {
  const written = Result.try(() => {
    const tar = measuredBytes(response, HttpHeader.MechaneCheckpointTarBytes);
    const inventory =
      'baseline' in archive ? measuredBytes(response, HttpHeader.MechaneCheckpointInventoryBytes) : Option.none();

    if (Option.isNone(tar) && Option.isNone(inventory)) {
      return;
    }

    const { machineId, generation, purpose } = checkpoint;
    if (!Schema.is(MachineId)(machineId) || !Schema.is(RecordId)(generation)) {
      return;
    }

    const { mode, bytes } = checkpointSaveSummary({ archive });
    const line = JSON.stringify({
      event: 'sandbox.checkpoint_captured',
      machineId,
      generation,
      purpose: purpose._tag,
      mode,
      tarBytes: Option.getOrUndefined(tar),
      tarLimitBytes: WORKSPACE_MAX_BYTES,
      gzipBytes: bytes,
      gzipLimitBytes: WORKSPACE_ARCHIVE_MAX_BYTES,
      inventoryBytes: Option.getOrUndefined(inventory),
    });

    console.log(line);
  });

  Result.getOrElse(written, () => undefined);
}
