import type { SqlCall } from '@mechane/store';
import { Option, Schema } from 'effect';
import { WorkspaceSnapshot } from './schemas.ts';

export type CommitWorkspaceInput = WorkspaceSnapshot & { readonly shouldClearRecovery: boolean };

/** Advances the durable head and queues the previous generation for deletion within the caller transaction. */
export function commitWorkspace({
  sql,
  generation,
  parent,
  archive,
  manifestSha256,
  capturedAt,
  capturedMachineId,
  capturedSequence,
  shouldClearRecovery,
}: SqlCall<CommitWorkspaceInput>): void {
  const codec = Schema.fromJsonString(WorkspaceSnapshot);

  const value = Schema.encodeSync(codec)({
    generation,
    parent,
    archive,
    manifestSha256,
    capturedAt,
    capturedMachineId,
    capturedSequence,
  });

  const retired = Option.getOrNull(parent);
  const retainedBaseline = baselineGeneration({ archive });
  const baseline = Option.getOrNull(retainedBaseline);

  // Record the old baseline before replacing the head. A live reference stays out of the deletion queue.
  sql.exec(
    "INSERT INTO workspace_retirements (generation) SELECT json_extract(head, '$.archive.baseline.generation') FROM sandbox_workspace WHERE slot = 1 AND json_extract(head, '$.archive.baseline.generation') IS NOT NULL AND json_extract(head, '$.archive.baseline.generation') IS NOT ? ON CONFLICT (generation) DO NOTHING",
    baseline,
  );

  const clearRecovery = Number(shouldClearRecovery);
  const machineId = Option.getOrNull(capturedMachineId);

  sql.exec(
    'UPDATE sandbox_workspace SET head = ?, checkpoint = NULL, file_checkpoint = NULL, checkpoint_error = NULL, recovery = CASE WHEN ? THEN NULL ELSE recovery END WHERE slot = 1',
    value,
    clearRecovery,
  );
  sql.exec(
    'UPDATE machines SET installed_generation = json_quote(?) WHERE id = ? AND installed_generation IS NOT NULL',
    generation,
    machineId,
  );
  sql.exec(
    'INSERT INTO workspace_retirements (generation) SELECT ? WHERE ? IS NOT NULL AND ? IS NOT ? ON CONFLICT (generation) DO NOTHING',
    retired,
    retired,
    retired,
    baseline,
  );
}

function baselineGeneration({ archive }: Pick<WorkspaceSnapshot, 'archive'>): Option.Option<string> {
  if ('baseline' in archive) {
    return Option.some(archive.baseline.generation);
  }

  return Option.none();
}
