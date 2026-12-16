import {
  boundedText,
  Bytes,
  BYTES_PER_KIBIBYTE,
  MachineId,
  MANAGED_SESSION_ID_PATTERN,
  RecordId,
  SHA256_DIGEST_PATTERN,
  SHA256_PATTERN,
  WorkspaceId,
} from '@mechane/records';
import { Duration, Schema } from 'effect';
import { ManagedRuntimeSpec } from './managed-runtime.ts';
import { SANDBOX_SERVICE_PREFIX } from './service.ts';

export const MANAGED_WORK_PATH = [SANDBOX_SERVICE_PREFIX, 'managed-work'].join('/');
export const MANAGED_PROVIDER_SCOPE_HEADER = 'x-mechane-provider-scope';
export const MANAGED_RELEASE_GENERATION_HEADER = 'x-mechane-release-generation';
export const ManagedProviderScope = Schema.String.check(Schema.isPattern(SHA256_PATTERN));

export const ManagedReleaseOutcome = {
  Pending: 'pending',
  Retryable: 'retryable',
  RepairRequired: 'repair_required',
  Conflict: 'conflict',
  RecoveryRequired: 'recovery_required',
  Completed: 'completed',
} as const;

export type ManagedReleaseOutcome = (typeof ManagedReleaseOutcome)[keyof typeof ManagedReleaseOutcome];
export const SANDBOX_INSTALLED_HANDOFF_PATH = '/internal/sandbox-owners/authorize-handoff';
export const MANAGED_WORK_DURABILITY_HEADER = 'x-mechane-work-durability';
export const MANAGED_WORK_DURABILITY_VERSION = 'v1';
export const MANAGED_WORK_FINGERPRINT_HEADER = 'x-mechane-work-fingerprint';
export const MANAGED_WORK_MAX_BYTES = 64 * BYTES_PER_KIBIBYTE;

export const ManagedSandboxWorkAction = {
  Start: 'start',
  Touch: 'touch',
  Release: 'release',
  Replace: 'replace',
} as const;

const workIdPattern = Schema.isPattern(/^work_[A-Za-z0-9_-]{1,128}$/u);
const WorkId = Schema.String.check(workIdPattern);
const sessionIdPattern = Schema.isPattern(MANAGED_SESSION_ID_PATTERN);
const SessionId = Schema.String.check(sessionIdPattern);
const environmentIdPattern = Schema.isPattern(/^env_[A-Za-z0-9_-]{1,128}$/u);
const EnvironmentId = Schema.String.check(environmentIdPattern);
const WORK_SECRET_MAX_BYTES = 32 * BYTES_PER_KIBIBYTE;
const workSecretMaxBytes = Bytes.make(WORK_SECRET_MAX_BYTES);
const WorkSecret = boundedText({ maxBytes: workSecretMaxBytes });
const WORKER_IDLE_MIN = Duration.seconds(1);
const WORKER_IDLE_MAX = Duration.hours(1);

const workerIdleRangeFilter = Schema.makeFilter((duration: Duration.Duration) => {
  const isAtLeastMin = Duration.isGreaterThanOrEqualTo(duration, WORKER_IDLE_MIN);
  const isAtMostMax = Duration.isLessThanOrEqualTo(duration, WORKER_IDLE_MAX);

  return isAtLeastMin && isAtMostMax;
});

const WorkerIdleDuration = Schema.DurationFromMillis.check(workerIdleRangeFilter);

export const ManagedWorkerSession = Schema.Struct({ environmentId: EnvironmentId, sessionId: SessionId });

export const ManagedWorkerAllocation = Schema.Struct({
  ...ManagedWorkerSession.fields,
  generation: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: Number.MAX_SAFE_INTEGER })),
});

export const ManagedGuestReplacement = Schema.Struct({
  ...ManagedWorkerAllocation.fields,
  machineId: MachineId,
  workspaceGeneration: RecordId,
  imageDigest: Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN)),
});

export const InstalledHandoff = Schema.Struct({
  ...ManagedWorkerAllocation.fields,
  workspaceId: WorkspaceId,
  workId: WorkId,
  fingerprint: Schema.String.check(Schema.isPattern(SHA256_PATTERN)),
});

const machineObjectIdPattern = Schema.isPattern(SHA256_PATTERN);
const machineObjectIdBrand = Schema.brand('MachineObjectId');

export const MachineObjectId = Schema.String.check(machineObjectIdPattern).pipe(machineObjectIdBrand);

export type ManagedGuestReplacementReceipt = { readonly machineObjectId: typeof MachineObjectId.Type };

export const ManagedWorkerClaim = Schema.Struct({
  ...ManagedWorkerSession.fields,
  workId: WorkId,
  workSecret: WorkSecret,
  apiOrigin: Schema.NonEmptyString,
  maxIdle: Schema.optionalKey(WorkerIdleDuration),
});

export type ManagedWorkerClaim = typeof ManagedWorkerClaim.Type;
export type ManagedWorkerClaimWire = typeof ManagedWorkerClaim.Encoded;

export const ManagedWorkerStart = Schema.Struct({
  ...ManagedWorkerClaim.fields,
  runtime: Schema.optionalKey(ManagedRuntimeSpec),
});

export type ManagedWorkerStart = typeof ManagedWorkerStart.Type;
