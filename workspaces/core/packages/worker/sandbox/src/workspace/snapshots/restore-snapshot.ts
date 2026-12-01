import { MachineStatus } from '@mechane/sandbox-store';
import type { WorkspaceRestoration, WorkspaceSnapshot } from '@mechane/sandbox-store';
import { StartupFailure, StartupPhase, workspaceRestoreSize, WorkspaceRestoreSource } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Array, DateTime, Duration, Option, Result } from 'effect';
import {
  WORKSPACE_RESTORE_ADMISSION_BATCH_PARTS,
  WORKSPACE_RESTORE_ADMISSION_DURATION,
  WORKSPACE_RESTORE_CONCURRENT_PARTS,
  WORKSPACE_TRANSFER_BATCH_DURATION,
  WORKSPACE_TRANSFER_BATCH_PARTS,
} from '../../constants.ts';
import { writeRestoreStageTiming } from '../../output/write-sandbox-diagnostic.ts';
import type { GuestConnection, MachineIdInput, WorkspaceProviderStepInput } from '../../types.ts';
import { verifyGenerationManifest } from '../generation-manifest.ts';
import { activateSnapshot } from './activate-snapshot.ts';
import { copySnapshotBatch } from './copy-snapshot-batch.ts';
import { isCurrentRestoration } from './current-restoration.ts';

type RestoreSnapshotInput = WorkspaceProviderStepInput &
  MachineIdInput & {
    readonly guest: GuestConnection;
    readonly snapshot: WorkspaceSnapshot;
    readonly deadline: Option.Option<DateTime.Utc>;
  };

/** An imported candidate must pass the same bounded guest verification as a committed snapshot. */
export async function restoreSnapshot({
  store,
  provider,
  workspace,
  guest,
  machineId,
  snapshot,
  deadline: admissionDeadline,
}: RestoreSnapshotInput): Promise<boolean> {
  const { generation, archive } = snapshot;
  const { parts: restoreParts, bytes: restoreBytes } = workspaceRestoreSize({ archive });
  const observedAt = DateTime.nowUnsafe();

  let restored = store.workspace().restoration;

  const isSameRestore = Option.exists(
    restored,
    (value) => value.machineId === machineId && value.generation === generation,
  );

  const hasRemainingParts = Option.exists(restored, (value) => value.part < restoreParts);

  if (!isSameRestore || hasRemainingParts) {
    store.advanceStartup({ machineId, phase: StartupPhase.Transfer, now: observedAt });
  }

  if (!isSameRestore) {
    const manifestStartedAt = DateTime.nowUnsafe();
    const started = performance.now();
    const promise = verifyGenerationManifest({ workspace, snapshot });
    const result = await capturePromise({ promise });
    const milliseconds = performance.now() - started;
    const elapsed = Duration.millis(milliseconds);

    writeRestoreStageTiming({ stage: 'manifest', machineId, generation, startedAt: manifestStartedAt, elapsed });

    Result.getOrThrow(result);

    if (Option.isSome(admissionDeadline)) {
      const live = store.liveMachine();

      const starting = Option.exists(
        live,
        (machine) => machine.id === machineId && machine.status === MachineStatus.Starting,
      );

      const drain = store.machineDrain({ machineId });
      const state = store.workspace();

      const sameHead = Option.exists(state.head, (head) => head.generation === generation);

      const sameRestoration = Option.match(restored, {
        onNone: () => Option.isNone(state.restoration),
        onSome: (restoration) => isCurrentRestoration({ store, restoration }),
      });

      const stillCurrent = sameHead && sameRestoration;

      if (!starting || Option.isSome(drain) || !stillCurrent) {
        return false;
      }
    }

    const startedAt = DateTime.nowUnsafe();

    const restoration: WorkspaceRestoration = {
      machineId,
      generation,
      part: 0,
      startedAt,
      source: WorkspaceRestoreSource.Archive,
    };

    store.saveRestoration(restoration);

    if (Option.isNone(admissionDeadline) || DateTime.isGreaterThanOrEqualTo(startedAt, admissionDeadline.value)) {
      return false;
    }

    restored = Option.some(restoration);
  }

  if (Option.isNone(restored)) {
    return false;
  }

  const restoration = restored.value;

  if (restoration.part === restoreParts) {
    return await activateSnapshot({ store, guest, restoration, archive });
  }

  const startedAt = DateTime.nowUnsafe();
  const sliceDeadline = DateTime.addDuration(startedAt, WORKSPACE_TRANSFER_BATCH_DURATION);
  const maximumDeadline = DateTime.addDuration(startedAt, WORKSPACE_RESTORE_ADMISSION_DURATION);

  // Keep the existing progress slice even when the caller's wait has elapsed.
  const requestedDeadline = Option.match(admissionDeadline, {
    onNone: () => sliceDeadline,
    onSome: (value) => DateTime.max(sliceDeadline, value),
  });

  const deadline = DateTime.min(requestedDeadline, maximumDeadline);
  const hasExtraBudget = DateTime.isGreaterThan(deadline, sliceDeadline);
  let batchParts = WORKSPACE_TRANSFER_BATCH_PARTS;

  if (hasExtraBudget) {
    batchParts = WORKSPACE_RESTORE_ADMISSION_BATCH_PARTS;
  }

  const partLimit = Math.min(restoration.part + batchParts, restoreParts);
  const parts = Array.range(restoration.part, partLimit - 1);
  const batches = Array.chunksOf(parts, WORKSPACE_RESTORE_CONCURRENT_PARTS);

  for (const batch of batches) {
    const part = Array.headNonEmpty(batch);
    const current = store.workspace().restoration;

    if (Option.isNone(current) || current.value.machineId !== machineId || current.value.generation !== generation) {
      return false;
    }

    if (current.value.part !== part) {
      return false;
    }

    const now = DateTime.nowUnsafe();

    if (DateTime.isGreaterThanOrEqualTo(now, deadline)) {
      return false;
    }

    const batchStartedAt = DateTime.nowUnsafe();
    const started = performance.now();
    const promise = copySnapshotBatch({ store, provider, workspace, guest, snapshot, restoration: current.value });
    const copied = await capturePromise({ promise });
    const finished = performance.now();
    const milliseconds = finished - started;
    const copiedAt = DateTime.nowUnsafe();

    const elapsed = Duration.millis(milliseconds);

    writeRestoreStageTiming({ stage: 'copy', machineId, generation, startedAt: batchStartedAt, elapsed });

    store.recordStartupWork({ machineId, phase: StartupPhase.Transfer, milliseconds });

    if (Result.isFailure(copied)) {
      store.failStartup({ machineId, failure: StartupFailure.Restore, now: copiedAt });
    }

    Result.getOrThrow(copied);

    const advanced = store.workspace().restoration;

    if (Option.isNone(advanced)) {
      return false;
    }

    if (
      advanced.value.machineId !== machineId ||
      advanced.value.generation !== generation ||
      advanced.value.part !== Math.min(part + WORKSPACE_RESTORE_CONCURRENT_PARTS, restoreParts)
    ) {
      return false;
    }

    store.observeRestoration({
      machineId,
      restoration: {
        generation,
        source: WorkspaceRestoreSource.Archive,
        bytes: restoreBytes,
        parts: restoreParts,
        copiedParts: advanced.value.part,
      },
      now: copiedAt,
    });

    if (advanced.value.part === restoreParts) {
      return await activateSnapshot({ store, guest, restoration: advanced.value, archive });
    }
  }

  return false;
}
