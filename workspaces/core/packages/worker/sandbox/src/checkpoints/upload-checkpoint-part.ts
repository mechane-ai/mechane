import { HttpMethod } from '@mechane/records';
import { FileCheckpointPurpose, FileCheckpointResult } from '@mechane/sandbox-store';
import {
  checkpointArchiveSegment,
  CheckpointFailureClass,
  WorkspaceStep,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { DateTime, Duration, Option, Result, Schema } from 'effect';
import { Hex } from 'effect/encoding';
import { ANSWER_SLACK } from '../constants.ts';
import { WorkspaceTransferFailed } from '../errors.ts';
import { readArchivePart } from '../files/read-archive-part.ts';
import type { GuestConnection } from '../types.ts';
import { isInterruptedWorkspaceRequest } from '../workspace/is-interrupted-workspace-request.ts';
import { observeWorkspaceTransfer } from '../workspace/observe-workspace-transfer.ts';
import { snapshotPartBytes } from '../workspace/snapshots/snapshot-part-bytes.ts';
import { workspacePartKey } from '../workspace/workspace-part-key.ts';
import { workspaceRequest } from '../workspace/workspace-request.ts';
import { checkpointDeadline } from './checkpoint-deadline.ts';
import { isCurrentCheckpoint } from './current-checkpoint.ts';
import type { ArchivedCheckpointInput } from './types.ts';

type UploadCheckpointPartInput = Pick<ArchivedCheckpointInput, 'store' | 'checkpoint' | 'archive' | 'workspace'> & {
  readonly guest: GuestConnection;
  readonly part: number;
};

/** Stores one validated archive part with an R2 checksum under its batch's unchanged checkpoint fence. */
export async function uploadCheckpointPart({
  checkpoint,
  archive,
  workspace,
  store,
  guest,
  part,
}: UploadCheckpointPartInput): Promise<void> {
  const { generation } = checkpoint;
  const segment = checkpointArchiveSegment({ archive });
  const bytes = await readCheckpointPart({ store, checkpoint, archive, guest, part });
  const selectedPart = Option.some(part);
  const key = workspacePartKey({ owner: workspace.owner, generation, part: selectedPart });
  const sha256 = await crypto.subtle.digest('SHA-256', bytes);

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return;
  }

  const uploaded = await workspace.bucket.put(key, bytes, {
    sha256,
    customMetadata: { archiveSha256: segment.sha256 },
    onlyIf: { etagDoesNotMatch: '*' },
  });

  const stored = Option.fromNullishOr(uploaded);

  if (Option.isSome(stored)) {
    return;
  }

  const found = await workspace.bucket.head(key);
  const existing = Option.fromNullishOr(found);
  const recorded = Option.flatMap(existing, (value) => Option.fromUndefinedOr(value.checksums.sha256));
  const expectedBytes = new Uint8Array(sha256);
  const expected = Hex.encode(expectedBytes);

  const actual = Option.map(recorded, (value) => {
    const digestBytes = new Uint8Array(value);

    return Hex.encode(digestBytes);
  });

  const size = Option.map(existing, (value) => value.size);
  const metadata = Option.flatMap(existing, (value) => Option.fromNullishOr(value.customMetadata));
  const archiveDigest = Option.map(metadata, (value) => value['archiveSha256']);

  const isMatching =
    Option.contains(size, bytes.byteLength) &&
    Option.contains(actual, expected) &&
    Option.contains(archiveDigest, segment.sha256);

  if (isMatching) {
    return;
  }

  const cause = new WorkspaceTransferFailed({
    generation,
    step: WorkspaceStep.Part,
    reason: 'immutable archive part conflicts with its checkpoint',
  });

  const failure = Result.fail(cause);

  Result.getOrThrow(failure);
}

type ReadCheckpointPartInput = Pick<UploadCheckpointPartInput, 'store' | 'checkpoint' | 'archive' | 'guest' | 'part'>;

type PartRequestInput = Omit<ReadCheckpointPartInput, 'store'> & { readonly init: RequestInit };

async function requestCheckpointPart({
  checkpoint,
  archive,
  guest,
  part,
  init,
}: PartRequestInput): Promise<Uint8Array<ArrayBuffer>> {
  const { generation, machineId } = checkpoint;
  const selectedPart = Option.some(part);
  const snapshot = { generation, parent: checkpoint.parent, archive };
  const lease = Option.none<number>();
  const step = WorkspaceStep.Part;
  const response = await workspaceRequest({ guest, machineId, generation, step, part: selectedPart, lease, init });

  const observedResponse = Option.some(response);

  const bytes = await observeWorkspaceTransfer({
    machineId,
    generation,
    step: WorkspaceStep.Part,
    part: selectedPart,
    phase: WorkspaceTransferPhase.ResponseBody,
    failurePhase: 'body',
    response: observedResponse,
    run: () => readArchivePart({ response }),
  });

  const expected = snapshotPartBytes({ snapshot, part });

  if (bytes.byteLength !== expected) {
    const cause = new WorkspaceTransferFailed({
      generation,
      step: WorkspaceStep.Part,
      bytes: bytes.byteLength,
      failureClass: CheckpointFailureClass.GuestRefusal,
      reason: 'archive part has the wrong byte count',
    });

    const failure = Result.fail(cause);

    Result.getOrThrow(failure);
  }

  return bytes;
}

/** A connection loss before or after headers shares one retry of the entire immutable part. */
async function readCheckpointPart({ store, ...request }: ReadCheckpointPartInput): Promise<Uint8Array<ArrayBuffer>> {
  const init = { method: HttpMethod.Get };
  const promise = requestCheckpointPart({ ...request, init });
  const first = await capturePromise({ promise });

  if (Result.isSuccess(first)) {
    return first.success;
  }

  const timeout = checkpointPartRetryTimeout({ store, checkpoint: request.checkpoint, cause: first.failure });

  if (Option.isNone(timeout)) {
    return Result.getOrThrow(first);
  }

  const timeoutMs = Duration.toMillis(timeout.value);
  const signal = AbortSignal.timeout(timeoutMs);

  const retry = requestCheckpointPart({ ...request, init: { ...init, signal } });
  const second = await capturePromise({ promise: retry });

  const recorded = Result.mapError(second, (failure) => {
    if (Schema.is(WorkspaceTransferFailed)(failure)) {
      return new WorkspaceTransferFailed({ ...failure, retries: 1 });
    }

    return failure;
  });

  return Result.getOrThrow(recorded);
}

type CheckpointPartRetryInput = Pick<ReadCheckpointPartInput, 'store' | 'checkpoint'> & { readonly cause: unknown };

function checkpointPartRetryTimeout({
  store,
  checkpoint,
  cause,
}: CheckpointPartRetryInput): Option.Option<Duration.Duration> {
  if (FileCheckpointPurpose.guards.Automatic(checkpoint.purpose)) {
    return Option.none();
  }

  const interruptedBody = Schema.is(WorkspaceTransferFailed)(cause) && cause.isPartReadInterrupted === true;

  if (!interruptedBody && !isInterruptedWorkspaceRequest({ cause })) {
    return Option.none();
  }

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return Option.none();
  }

  const operation = store.readFileCheckpoint({ purpose: checkpoint.purpose });
  const pending = Option.filter(operation, ({ result }) => FileCheckpointResult.guards.Pending(result));

  return Option.flatMap(pending, ({ startedAt }) => {
    const now = DateTime.nowUnsafe();
    const deadline = checkpointDeadline({ purpose: checkpoint.purpose, startedAt });
    const remainingMs = DateTime.toEpochMillis(deadline) - DateTime.toEpochMillis(now);
    const requestMs = Duration.toMillis(ANSWER_SLACK);
    const timeoutMs = Math.min(remainingMs, requestMs);

    if (timeoutMs <= 0) {
      return Option.none();
    }

    const timeout = Duration.millis(timeoutMs);

    return Option.some(timeout);
  });
}
