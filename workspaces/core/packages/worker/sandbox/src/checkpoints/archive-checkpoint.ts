import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { FileCheckpointPurpose } from '@mechane/sandbox-store';
import {
  ArchiveMode,
  checkpointArchiveSegment,
  fullWorkspaceBaseline,
  sameWorkspaceBaseline,
  SANDBOX_ARCHIVE_PART_BYTES,
  SandboxAction,
  SandboxArchive,
  WORKSPACE_ARCHIVE_MAX_BYTES,
  WORKSPACE_DIFFERENTIAL_MAX_BYTES,
  WorkspaceArchiveRequest,
  WorkspaceStep,
  WorkspaceTransferPhase,
} from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { WorkspaceTransferFailed } from '../errors.ts';
import { writeArchiveCapture } from '../output/write-sandbox-diagnostic.ts';
import type { GuestConnection } from '../types.ts';
import { observeWorkspaceTransfer } from '../workspace/observe-workspace-transfer.ts';
import { workspaceRequest } from '../workspace/workspace-request.ts';
import { isCurrentCheckpoint } from './current-checkpoint.ts';
import type { CheckpointStepInput } from './types.ts';

type ArchiveCheckpointInput = CheckpointStepInput & { readonly guest: GuestConnection };

/** Polls the guest archive job and persists its validated metadata before transferring parts. */
export async function archiveCheckpoint({ store, checkpoint, guest }: ArchiveCheckpointInput): Promise<void> {
  const { generation, machineId } = checkpoint;
  const part = Option.none();

  const mode = archiveMode({ store, checkpoint });

  const codec = Schema.fromJsonString(WorkspaceArchiveRequest);
  const incremental = incrementalRequest({ store, checkpoint, mode });
  const body = Schema.encodeSync(codec)({ mode, incremental });

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return;
  }

  const step = WorkspaceStep.Checkpoint;
  const init: RequestInit = { method: HttpMethod.Put, headers: { [HttpHeader.ContentType]: MediaType.Json }, body };
  const lease = Option.some(checkpoint.lease);
  const response = await workspaceRequest({ guest, machineId, generation, step, part, init, lease });

  if (response.status === HttpStatusCode.NoContent) {
    return;
  }

  const observedResponse = Option.some(response);

  const text = await observeWorkspaceTransfer({
    machineId,
    generation,
    step,
    part,
    phase: WorkspaceTransferPhase.ResponseBody,
    failurePhase: 'body',
    response: observedResponse,
    run: () => response.text(),
  });

  const archive = await observeWorkspaceTransfer({
    machineId,
    generation,
    step: WorkspaceStep.Archive,
    part,
    phase: WorkspaceTransferPhase.ResponseBody,
    failurePhase: 'decode',
    response: observedResponse,
    run: async () => decodeCheckpointArchive({ generation, body: text, incremental }),
  });

  if (!isCurrentCheckpoint({ store, checkpoint })) {
    return;
  }

  store.saveCheckpoint({ ...checkpoint, archive: Option.some(archive) });
  writeArchiveCapture({ checkpoint, archive, response });
}

type ArchiveModeInput = Pick<ArchiveCheckpointInput, 'store' | 'checkpoint'>;

function archiveMode({ store, checkpoint }: ArchiveModeInput): ArchiveMode {
  const purpose = checkpoint.purpose;

  if (FileCheckpointPurpose.guards.InstalledTool(purpose)) {
    return ArchiveMode.InstalledTool;
  }

  if (FileCheckpointPurpose.guards.Automatic(purpose)) {
    return ArchiveMode.Snapshot;
  }

  if (FileCheckpointPurpose.guards.Drain(purpose)) {
    return ArchiveMode.Drain;
  }

  const maintenance = store.portableMaintenance();
  const isUpgrade = Option.isSome(maintenance) && maintenance.value.action === SandboxAction.Upgrade;

  if (isUpgrade) {
    return ArchiveMode.Drain;
  }

  return ArchiveMode.Snapshot;
}

type IncrementalRequestInput = ArchiveModeInput & { readonly mode: ArchiveMode };

function incrementalRequest({
  store,
  checkpoint,
  mode,
}: IncrementalRequestInput): WorkspaceArchiveRequest['incremental'] {
  if (mode !== ArchiveMode.InstalledTool) {
    if (!FileCheckpointPurpose.guards.Drain(checkpoint.purpose)) {
      return Option.none();
    }

    const machine = store.installedMachineRecovery({ machineId: checkpoint.machineId });

    if (Option.isNone(machine) || machine.value.isLost) {
      return Option.none();
    }
  }

  const { head } = store.workspace();

  if (Option.isNone(head) || !Option.contains(checkpoint.parent, head.value.generation)) {
    const baseline = Option.none();

    return Option.some({ baseline });
  }

  const full = fullWorkspaceBaseline(head.value);
  const baseline = Option.some(full);

  return Option.some({ baseline });
}

type DecodeCheckpointArchiveInput = {
  readonly generation: string;
  readonly body: string;
  readonly incremental: WorkspaceArchiveRequest['incremental'];
};

function decodeCheckpointArchive({ generation, body, incremental }: DecodeCheckpointArchiveInput): SandboxArchive {
  const schema = Schema.toType(SandboxArchive);
  const codec = Schema.fromJsonString(schema);
  const decoded = Schema.decodeUnknownResult(codec)(body);

  const checked = Result.mapError(
    decoded,
    (failure) => new WorkspaceTransferFailed({ generation, step: WorkspaceStep.Archive, reason: failure.message }),
  );

  const archive = Result.getOrThrow(checked);

  const segment = checkpointArchiveSegment({ archive });

  const expected = Option.flatMap(incremental, ({ baseline }) => baseline);

  const hasWrongBaseline =
    'baseline' in archive &&
    !Option.exists(expected, (baseline) => sameWorkspaceBaseline({ expected: baseline, observed: archive.baseline }));

  const isOversizedDifferential = 'baseline' in archive && segment.bytes > WORKSPACE_DIFFERENTIAL_MAX_BYTES;
  const isOutsideLimits = segment.bytes === 0 || segment.bytes > WORKSPACE_ARCHIVE_MAX_BYTES;
  const expectedParts = Math.ceil(segment.bytes / SANDBOX_ARCHIVE_PART_BYTES);
  const hasInvalidParts = isOutsideLimits || segment.parts !== expectedParts;

  if (hasWrongBaseline || isOversizedDifferential || hasInvalidParts) {
    const cause = new WorkspaceTransferFailed({
      generation,
      step: WorkspaceStep.Archive,
      reason: 'archive metadata has an invalid part count',
    });

    const failure = Result.fail(cause);

    Result.getOrThrow(failure);
  }

  return archive;
}
