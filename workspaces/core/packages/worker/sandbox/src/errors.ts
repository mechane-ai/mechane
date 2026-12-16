import { RecordId } from '@mechane/records';
import {
  CheckpointFailureClass,
  SandboxRecoveryCheckpointRefusalReason,
  WorkspaceStep,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';

const Measurement = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** A maintenance request cannot proceed without violating its recorded workspace intent. */
export class PortableMaintenanceRefused extends Schema.TaggedError<PortableMaintenanceRefused>()(
  'PortableMaintenanceRefused',
  { reason: Schema.String },
) {}

/** A workspace transfer could not complete its requested operation. */
export class WorkspaceTransferFailed extends Schema.TaggedError<WorkspaceTransferFailed>()('WorkspaceTransferFailed', {
  generation: RecordId,
  step: Schema.Enum(WorkspaceStep),
  reason: Schema.String,
  failureClass: Schema.optionalKey(Schema.Enum(CheckpointFailureClass)),
  bytes: Schema.optionalKey(Measurement),
  limitBytes: Schema.optionalKey(Measurement),
  guestElapsedMs: Schema.optionalKey(Measurement),
  retries: Schema.optionalKey(Measurement),
  isPartReadInterrupted: Schema.optionalKey(Schema.Boolean),
  observation: Schema.optionalKey(
    Schema.Struct({
      phase: Schema.Enum(WorkspaceTransferPhase),
      elapsed: Schema.DurationFromMillis,
      part: Schema.optionalKey(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
    }),
  ),
}) {}

/** Only a failed stream read can interrupt a successful response. An invalid part remains terminal. */
export class ArchivePartInterrupted extends Schema.TaggedError<ArchivePartInterrupted>()('ArchivePartInterrupted', {
  bytes: Schema.Int,
  isTimeout: Schema.Boolean,
}) {}

export class RecoveryCheckpointRefused extends Schema.TaggedError<RecoveryCheckpointRefused>()(
  'RecoveryCheckpointRefused',
  { reason: Schema.Enum(SandboxRecoveryCheckpointRefusalReason) },
) {}
