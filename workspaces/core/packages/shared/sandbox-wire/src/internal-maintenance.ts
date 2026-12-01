import {
  BYTES_PER_KIBIBYTE,
  RecordId,
  RecordText,
  RemoteSandboxId,
  SandboxOperationId,
  SHA256_PATTERN,
  wireStruct,
} from '@mechane/records';
import { Schema } from 'effect';
import { SandboxEnvironmentState } from './environment-state.ts';

/** Maintenance is explicit; inspecting a sandbox never wakes it. */
export const SandboxAction = {
  Show: 'show',
  Upgrade: 'upgrade',
  Delete: 'delete',
  Cancel: 'cancel',
  Restore: 'restore',
} as const;

export type SandboxAction = (typeof SandboxAction)[keyof typeof SandboxAction];

/** Maintenance holds new executions until it finishes, fails, or is canceled. */
export const SandboxPhase = {
  Idle: 'idle',
  Quiesce: 'quiesce',
  Create: 'create',
  Restore: 'restore',
  Commit: 'commit',
  Retire: 'retire',
  Done: 'done',
  Failed: 'failed',
} as const;

export type SandboxPhase = (typeof SandboxPhase)[keyof typeof SandboxPhase];

/** A maintenance id makes retries resume the same operation; null selects inspection only. */
export const SandboxRequest = wireStruct({
  fields: {
    action: Schema.Literals([SandboxAction.Show, SandboxAction.Upgrade, SandboxAction.Delete, SandboxAction.Cancel]),
    /** Null for inspection; changes carry the id used by every retry. */
    operationId: Schema.OptionFromNullOr(SandboxOperationId),
  },
});

export type SandboxRequest = typeof SandboxRequest.Type;

/** Provider identifiers are observable, while provider credentials remain inside the service. */
export const SandboxReport = wireStruct({
  fields: {
    provider: RecordText,
    /** Null before any provider VM is bound or after explicit deletion. */
    sandboxId: Schema.OptionFromNullOr(RemoteSandboxId),
    status: RecordText,
    /** Null when the provider no longer reports a VM. */
    image: Schema.OptionFromNullOr(RecordText),
    desiredImage: RecordText,
    /** Null before the first maintenance request. */
    operationId: Schema.OptionFromNullOr(SandboxOperationId),
    /** Null before the first maintenance request. */
    action: Schema.OptionFromNullOr(Schema.Enum(SandboxAction)),
    phase: Schema.Enum(SandboxPhase),
    lastError: Schema.OptionFromNullOr(RecordText),
    environment: SandboxEnvironmentState,
  },
});

export type SandboxReport = typeof SandboxReport.Type;

/** One checksummed tar stream stored as bounded R2 parts. */
export const WorkspaceArchiveSegment = Schema.Struct({
  bytes: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  parts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  sha256: Schema.String.check(Schema.isPattern(SHA256_PATTERN)),
});

export type WorkspaceArchiveSegment = typeof WorkspaceArchiveSegment.Type;

export const WorkspaceArchiveBaseline = Schema.Struct({ generation: RecordId, ...WorkspaceArchiveSegment.fields });
export type WorkspaceArchiveBaseline = typeof WorkspaceArchiveBaseline.Type;

/** A differential is cumulative against a single immutable full baseline. */
export const WorkspaceDifferentialArchive = Schema.Struct({
  baseline: WorkspaceArchiveBaseline,
  differential: WorkspaceArchiveSegment,
});

export type WorkspaceDifferentialArchive = typeof WorkspaceDifferentialArchive.Type;

export const SandboxArchive = Schema.Union([WorkspaceArchiveSegment, WorkspaceDifferentialArchive]);
export type SandboxArchive = typeof SandboxArchive.Type;

export const SANDBOX_ARCHIVE_PART_BYTES = 1024 * BYTES_PER_KIBIBYTE;
