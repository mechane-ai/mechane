import { HttpHeader, HttpStatusCode, MediaType } from '@mechane/records';
import { CheckpointFailureClass, SandboxArchive, WorkspaceStep } from '@mechane/sandbox-wire';
import { Effect, Schema } from 'effect';
import { archiveWorkspace } from '../archives/archive-workspace.ts';
import type { ArchiveWorkspaceInput } from '../archives/archive-workspace.ts';
import { restoreWorkspace } from '../archives/restore-workspace.ts';
import type { ObserveStartupPhase } from '../bootstrap/startup-progress.ts';
import { WorkspaceFailed } from '../errors.ts';
import type { ServedAnswer, WorkspaceFilesInput, WorkspaceRequest } from '../types.ts';
import { readWorkspaceBody } from './read-workspace-body.ts';

type WorkspaceOperationInput = WorkspaceFilesInput &
  WorkspaceRequest &
  Pick<ArchiveWorkspaceInput, 'ownedProcessGroups' | 'retainFreeze' | 'baselineCache'> & {
    readonly onRestorePhase: ObserveStartupPhase;
  };

/** Archive transfer metadata uses the decoded record form on the guest wire. */
const ArchiveRecord = Schema.toType(SandboxArchive);
const ArchiveBody = Schema.fromJsonString(ArchiveRecord);

/** Runs an archive or restore job and returns its completed guest response. */
export const workspaceOperation = Effect.fn('workspaceOperation')(function* (
  input: WorkspaceOperationInput,
): Effect.fn.Return<ServedAnswer, WorkspaceFailed> {
  const { generation, step } = input;

  switch (step) {
    case WorkspaceStep.Archive:
      return yield* new WorkspaceFailed({ generation, step, reason: 'the bare archive route is no longer supported' });
    case WorkspaceStep.Checkpoint:
      return yield* answerArchive(input);
    case WorkspaceStep.Part:
    case WorkspaceStep.Release:
    case WorkspaceStep.Restore:
      break;
  }

  const body = yield* readWorkspaceBody(input);
  const text = body.toString('utf8');

  const archive = yield* Schema.decodeUnknownEffect(ArchiveBody)(text).pipe(
    Effect.mapError((failure) => new WorkspaceFailed({ generation, step, reason: failure.message })),
  );

  yield* restoreWorkspace({ ...input, archive, onPhase: input.onRestorePhase });

  return { status: HttpStatusCode.Ok, headers: {}, body: '' };
});

const answerArchive = Effect.fn('answerArchive')(function* (
  input: WorkspaceOperationInput,
): Effect.fn.Return<ServedAnswer, WorkspaceFailed> {
  // A poll can see a completed job long after its archive failed.
  const started = performance.now();

  const { archive, tarBytes, inventoryBytes, estimatedTarBytes } = yield* archiveWorkspace(input).pipe(
    Effect.mapError(
      ({ generation, step, reason, evidence = { failureClass: CheckpointFailureClass.GuestRefusal } }) => {
        const finished = performance.now();
        const guestElapsedMs = Math.round(finished - started);

        return new WorkspaceFailed({ generation, step, reason, evidence: { ...evidence, guestElapsedMs } });
      },
    ),
  );
  const body = Schema.encodeSync(ArchiveBody)(archive);
  const headers: Record<string, string> = { [HttpHeader.ContentType]: MediaType.Json };

  if (tarBytes !== undefined) {
    headers[HttpHeader.MechaneCheckpointTarBytes] = String(tarBytes);
  }

  if (inventoryBytes !== undefined) {
    headers[HttpHeader.MechaneCheckpointInventoryBytes] = String(inventoryBytes);
  }

  if (estimatedTarBytes !== undefined) {
    headers[HttpHeader.MechaneCheckpointEstimatedTarBytes] = String(estimatedTarBytes);
  }

  return { status: HttpStatusCode.Ok, headers, body };
});
