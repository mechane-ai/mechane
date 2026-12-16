import { RecordId, SandboxOperationId } from '@mechane/records';
import { Schema } from 'effect';

export const CheckpointFailureClass = {
  Permission: 'permission',
  Unreadable: 'unreadable',
  StagingDisk: 'staging_disk',
  TarLimit: 'tar_limit',
  GzipLimit: 'gzip_limit',
  WriterFreeze: 'writer_freeze',
  GenerationConflict: 'generation_conflict',
  GuestRefusal: 'guest_refusal',
  Transport: 'transport',
  Upload: 'upload',
  Manifest: 'manifest',
  Timeout: 'timeout',
  Unknown: 'unknown',
} as const;

export type CheckpointFailureClass = (typeof CheckpointFailureClass)[keyof typeof CheckpointFailureClass];

export const WorkspaceTransferPhase = {
  Request: 'request',
  ResponseBody: 'response_body',
  Archive: 'archive',
  Parts: 'part_transfer',
  Manifest: 'manifest',
} as const;

export type WorkspaceTransferPhase = (typeof WorkspaceTransferPhase)[keyof typeof WorkspaceTransferPhase];

const Measurement = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Milliseconds = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));

/** Earlier receipts recorded only the operation, generation and transfer phase. */
export const CheckpointFailureMetadata = Schema.Struct({
  operationId: SandboxOperationId,
  generation: RecordId,
  phase: Schema.Enum(WorkspaceTransferPhase),
  failureClass: Schema.optionalKey(Schema.Enum(CheckpointFailureClass)),
  part: Schema.optional(Measurement),
  bytes: Schema.optional(Measurement),
  archiveBytes: Schema.optional(Measurement),
  limitBytes: Schema.optional(Measurement),
  retries: Schema.optionalKey(Measurement),
  guestElapsedMs: Schema.optional(Measurement),
  elapsedMs: Schema.optionalKey(Milliseconds),
  stepElapsedMs: Schema.optionalKey(Milliseconds),
});

export type CheckpointFailureMetadata = typeof CheckpointFailureMetadata.Type;
