import { FileCheckpointPurpose } from '@mechane/sandbox-store';
import { checkpointArchiveSegment } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Array, DateTime, Duration, Option, Result } from 'effect';
import {
  WORKSPACE_CHECKPOINT_CONCURRENT_PARTS,
  WORKSPACE_TRANSFER_BATCH_DURATION,
  WORKSPACE_TRANSFER_BATCH_PARTS,
} from '../constants.ts';
import { releaseMachineWorkspace } from '../workspace/release-machine-workspace.ts';
import { advanceCheckpointStep } from './advance-checkpoint-step.ts';
import { isCurrentCheckpoint } from './current-checkpoint.ts';
import { failCheckpoint } from './fail-checkpoint.ts';
import { releaseAutomaticCheckpoint } from './release-automatic-checkpoint.ts';
import { releaseRecoveryCheckpoint } from './release-recovery-checkpoint.ts';
import type { CheckpointStepInput } from './types.ts';

/** A failed save leaves the live files available for cleanup and the previously committed head intact. */
export async function advanceCheckpoint({
  store,
  provider,
  workspace,
  checkpoint,
}: CheckpointStepInput): Promise<void> {
  if (checkpoint.isAborting) {
    await releaseAutomaticCheckpoint({ store, provider, checkpoint });

    return;
  }

  const startedAt = DateTime.nowUnsafe();
  const deadline = DateTime.addDuration(startedAt, WORKSPACE_TRANSFER_BATCH_DURATION);
  const lastPart = checkpoint.part + WORKSPACE_TRANSFER_BATCH_PARTS - 1;
  const parts = Array.range(checkpoint.part, lastPart);
  const batches = Array.chunksOf(parts, WORKSPACE_CHECKPOINT_CONCURRENT_PARTS);

  for (const batch of batches) {
    const part = Array.headNonEmpty(batch);
    const current = store.workspace().checkpoint;

    if (
      Option.isNone(current) ||
      current.value.generation !== checkpoint.generation ||
      current.value.machineId !== checkpoint.machineId
    ) {
      return;
    }

    if (current.value.part !== part) {
      return;
    }

    const input = { store, provider, workspace, checkpoint: current.value };

    if (!(await runCheckpointStep(input))) {
      return;
    }

    const saved = store.workspace().checkpoint;

    if (
      Option.isNone(saved) ||
      saved.value.generation !== checkpoint.generation ||
      saved.value.machineId !== checkpoint.machineId
    ) {
      return;
    }

    // Publication failures belong to the final durable cursor. The earlier batch's fence would discard them.
    const { archive } = saved.value;

    if (Option.isSome(archive) && saved.value.part === checkpointArchiveSegment({ archive: archive.value }).parts) {
      if (saved.value.part > part) {
        await runCheckpointStep({ ...input, checkpoint: saved.value });
      }

      return;
    }

    if (saved.value.part !== current.value.part + batch.length) {
      return;
    }

    const now = DateTime.nowUnsafe();

    if (DateTime.isGreaterThanOrEqualTo(now, deadline)) {
      return;
    }
  }
}

async function runCheckpointStep(input: CheckpointStepInput): Promise<boolean> {
  const { store, checkpoint } = input;
  const stepStarted = performance.now();
  const promise = advanceCheckpointStep(input);
  const advanced = await capturePromise({ promise });

  if (Result.isSuccess(advanced)) {
    return true;
  }

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return false;
  }

  const stepFinished = performance.now();
  const elapsedMs = Math.round(stepFinished - stepStarted);
  const elapsed = Duration.millis(elapsedMs);

  failCheckpoint({ ...input, cause: advanced.failure, elapsed });

  if (FileCheckpointPurpose.guards.Recovery(checkpoint.purpose)) {
    await releaseRecoveryCheckpoint(input);

    return false;
  }

  if (
    FileCheckpointPurpose.guards.Automatic(checkpoint.purpose) ||
    FileCheckpointPurpose.guards.InstalledTool(checkpoint.purpose)
  ) {
    return false;
  }

  await releaseMachineWorkspace({ ...input, machineId: checkpoint.machineId });

  return false;
}
