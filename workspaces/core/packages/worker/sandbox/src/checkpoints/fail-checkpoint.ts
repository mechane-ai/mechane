import { MachineId } from '@mechane/records';
import { FileCheckpointPurpose, FileCheckpointResult } from '@mechane/sandbox-store';
import {
  checkpointArchiveSegment,
  CheckpointFailureClass,
  guestWorkspacePath,
  SANDBOX_FAILURE_MAX_CHARS,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import { DateTime, Duration, Option, Schema } from 'effect';
import { AUTOMATIC_CHECKPOINT_RETRY } from '../constants.ts';
import { WorkspaceTransferFailed } from '../errors.ts';
import { writeCheckpointFailure } from '../output/write-sandbox-diagnostic.ts';
import type { CheckpointFailureDiagnostic } from '../output/write-sandbox-diagnostic.ts';
import type { CheckpointStepInput } from './types.ts';

type FailedCheckpointInput = CheckpointStepInput & { readonly cause: unknown; readonly elapsed: Duration.Duration };
type WorkspaceTransferObservation = NonNullable<WorkspaceTransferFailed['observation']>;

/** Keeps failed live files available without replacing their last committed snapshot. */
export function failCheckpoint({ store, checkpoint, cause, elapsed }: FailedCheckpointInput): void {
  const { machineId, generation } = checkpoint;

  const reason = failureReason({ checkpoint, cause, elapsed });

  if (FileCheckpointPurpose.guards.Automatic(checkpoint.purpose)) {
    const now = DateTime.nowUnsafe();
    const at = DateTime.addDuration(now, AUTOMATIC_CHECKPOINT_RETRY);
    const error = Option.some(reason);

    store.atomic({
      run: () => {
        store.saveCheckpoint({ ...checkpoint, isAborting: true });
        store.scheduleAutomaticCheckpoint({ at, error });
      },
    });

    return;
  }

  const recover: () => void = () => {
    const result = FileCheckpointResult.cases.Failed.make({ reason });

    store.finishFileCheckpoint({ purpose: checkpoint.purpose, result });

    if (FileCheckpointPurpose.guards.InstalledTool(checkpoint.purpose)) {
      store.saveCheckpoint({ ...checkpoint, isAborting: true });

      return;
    }

    if (FileCheckpointPurpose.guards.Recovery(checkpoint.purpose)) {
      return;
    }

    if (FileCheckpointPurpose.guards.Drain(checkpoint.purpose)) {
      const identity = MachineId.make(machineId);

      store.clearMachineDrain({ machineId: identity });
    }

    store.recoverWorkspace({ generation, machineId, reason });
  };

  store.atomic({ run: recover });
}

type FailureInput = Pick<FailedCheckpointInput, 'checkpoint' | 'cause' | 'elapsed'>;

function failureReason({ checkpoint, cause, elapsed }: FailureInput): string {
  const transfer = Option.liftPredicate(Schema.is(WorkspaceTransferFailed))(cause);
  const observed = Option.flatMap(transfer, (failure) => Option.fromUndefinedOr(failure.observation));
  const archive = Option.map(checkpoint.archive, (value) => checkpointArchiveSegment({ archive: value }));

  const observation: WorkspaceTransferObservation = Option.getOrElse(observed, () => {
    if (Option.isNone(archive)) {
      return { phase: WorkspaceTransferPhase.Archive, elapsed };
    }

    if (checkpoint.part < archive.value.parts) {
      return { phase: WorkspaceTransferPhase.Parts, elapsed };
    }

    return { phase: WorkspaceTransferPhase.Manifest, elapsed };
  });

  const knownPath = Option.map(transfer, (failure) => {
    const part = Option.fromUndefinedOr(observation.part);

    return guestWorkspacePath({
      machineId: checkpoint.machineId,
      generation: checkpoint.generation,
      step: failure.step,
      part,
    });
  });

  const path = Option.getOrNull(knownPath);
  const details = failureDetails({ checkpoint, transfer, observation, elapsed });
  const metadata = JSON.stringify({ ...details, path });

  writeCheckpointFailure({ machineId: checkpoint.machineId, details });

  return `workspace transfer ${metadata}: ${details.failureClass}`.slice(0, SANDBOX_FAILURE_MAX_CHARS);
}

type FailureDetailsInput = Pick<FailureInput, 'checkpoint' | 'elapsed'> & {
  readonly transfer: Option.Option<WorkspaceTransferFailed>;
  readonly observation: WorkspaceTransferObservation;
};

function failureDetails({
  checkpoint,
  transfer,
  observation,
  elapsed,
}: FailureDetailsInput): CheckpointFailureDiagnostic {
  const { phase } = observation;
  const recorded = Option.flatMap(transfer, (failure) => Option.fromUndefinedOr(failure.failureClass));

  const failureClass = Option.getOrElse(recorded, () => {
    if (phase === WorkspaceTransferPhase.Manifest) {
      return CheckpointFailureClass.Manifest;
    }

    if (phase === WorkspaceTransferPhase.Parts) {
      return CheckpointFailureClass.Upload;
    }

    return CheckpointFailureClass.Unknown;
  });

  const archive = Option.map(checkpoint.archive, (value) => checkpointArchiveSegment({ archive: value }).bytes);
  const archiveBytes = Option.getOrUndefined(archive);
  const measurements: Pick<WorkspaceTransferFailed, 'bytes' | 'limitBytes' | 'guestElapsedMs' | 'retries'> =
    Option.getOrElse(transfer, () => ({}));

  const { bytes, limitBytes, guestElapsedMs, retries = 0 } = measurements;

  return {
    operationId: checkpoint.purpose.operationId,
    purpose: checkpoint.purpose._tag,
    generation: checkpoint.generation,
    cursor: checkpoint.part,
    part: observation.part,
    phase,
    failureClass,
    bytes,
    archiveBytes,
    limitBytes,
    guestElapsedMs,
    retries,
    elapsedMs: Duration.toMillis(observation.elapsed),
    stepElapsedMs: Duration.toMillis(elapsed),
  };
}
