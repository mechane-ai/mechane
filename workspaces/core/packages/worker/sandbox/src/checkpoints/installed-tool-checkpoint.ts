import { MachineId, RecordId, recordIdFromDigest, SandboxOperationId } from '@mechane/records';
import type { ModelToolCallId } from '@mechane/records';
import { FileCheckpointPurpose, FileCheckpointResult, MachineStatus } from '@mechane/sandbox-store';
import { installedToolResultId, InstalledToolResultJson } from '@mechane/sandbox-wire';
import type {
  InstalledToolDelivery,
  InstalledToolReceipt,
  InstalledToolResult,
  ManagedWorkerClaim,
} from '@mechane/sandbox-wire';
import { DateTime, Option, Result, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { maintenanceActive } from '../maintenance/maintenance-active.ts';
import type { WorkspaceProviderStepInput } from '../types.ts';
import { releaseWorkspace } from '../workspace/release-workspace.ts';
import { workspaceOwnerKey } from '../workspace/workspace-part-key.ts';

type ToolWork = Pick<ManagedWorkerClaim, 'workId'>;
type ToolIdentity = ToolWork & { readonly toolId: ModelToolCallId };
type ToolCheckpointInput = WorkspaceProviderStepInput & ToolWork & { readonly event: InstalledToolResult };
type ReceiptScope = Pick<WorkspaceProviderStepInput, 'store' | 'workspace'>;
type ReceiptInput = ReceiptScope & ToolWork;
type DeliveryInput = ReceiptScope & Omit<typeof InstalledToolDelivery.Type, 'generation'>;
type ReadInput = Pick<ReceiptScope, 'store'> & ToolIdentity;
type ReceiptPrefix = ToolWork & { readonly owner: string };
type ReceiptKey = ReceiptPrefix & { readonly operationId: SandboxOperationId };

class InstalledToolReceiptInvalid extends Schema.TaggedError<InstalledToolReceiptInvalid>()(
  'InstalledToolReceiptInvalid',
  { reason: Schema.NonEmptyString },
) {}

function operation({ workId, toolId }: ToolIdentity): SandboxOperationId {
  const coordinates = JSON.stringify([workId, toolId]);
  const digest = createHash('sha256').update(coordinates).digest('hex');
  const id = recordIdFromDigest({ digest });

  return SandboxOperationId.make(id);
}

function receiptPrefix({ owner, workId }: ReceiptPrefix): string {
  const workspace = workspaceOwnerKey({ owner });
  const path = ['tool-results', workId, ''].join('/');

  return workspace + path;
}

function receiptKey({ owner, workId, operationId }: ReceiptKey): string {
  const prefix = receiptPrefix({ owner, workId });

  return `${prefix}${operationId}`;
}

export async function prepareInstalledToolCheckpoint({
  store,
  provider,
  workspace,
  workId,
  event,
}: ToolCheckpointInput): Promise<FileCheckpointResult> {
  const toolId = installedToolResultId({ event });
  const operationId = operation({ workId, toolId });
  const encoded = Schema.encodeSync(InstalledToolResultJson)(event);
  const resultDigest = createHash('sha256').update(encoded).digest('hex');
  const purpose = FileCheckpointPurpose.cases.InstalledTool.make({ operationId, toolId, workId, resultDigest });
  const now = DateTime.nowUnsafe();
  const existing = store.claimFileCheckpoint({ purpose, now });

  if (!FileCheckpointResult.guards.Pending(existing.result)) {
    return existing.result;
  }

  const state = store.workspace();
  const machine = store.liveMachine();

  if (Option.isSome(state.checkpoint) && state.checkpoint.value.purpose.operationId === operationId) {
    return existing.result;
  }

  const unallocated = FileCheckpointResult.cases.Unallocated.make({});

  if (Option.isSome(state.checkpoint) || Option.isSome(state.recovery) || maintenanceActive({ store })) {
    return unallocated;
  }

  if (Option.isNone(machine) || machine.value.status !== MachineStatus.Ready) {
    return unallocated;
  }

  const machineId = MachineId.make(machine.value.id);
  const guest = await provider.connect({ machineId });

  if (Option.isNone(guest)) {
    return unallocated;
  }

  const released = await releaseWorkspace({ store, provider, workspace, machineId, guest: guest.value });

  if (!released) {
    return unallocated;
  }

  const key = receiptKey({ owner: workspace.owner, workId, operationId });

  await workspace.bucket.put(key, encoded);

  const generation = RecordId.make(crypto.randomUUID());
  const startedAt = DateTime.nowUnsafe();

  store.atomic({
    run: () => {
      store.noteWorkspaceActivity({ now: startedAt });

      const current = store.workspace();
      const parent = Option.map(current.head, (head) => head.generation);
      const capturedSequence = Option.some(current.activitySequence);
      const archive = Option.none();

      store.saveCheckpoint({
        purpose,
        generation,
        parent,
        capturedSequence,
        machineId,
        startedAt,
        archive,
        part: 0,
        isAborting: false,
      });
    },
  });

  return existing.result;
}

export async function nextInstalledToolReceipt({
  store,
  workspace,
  workId,
}: ReceiptInput): Promise<typeof InstalledToolReceipt.Type | null> {
  const pending = store.nextInstalledToolResult({ workId });

  if (Option.isNone(pending)) {
    assertNoPendingCheckpoint({ store, workId });

    return null;
  }

  const { purpose, result } = pending.value;
  const key = receiptKey({ owner: workspace.owner, workId, operationId: purpose.operationId });
  const found = await workspace.bucket.get(key);
  const object = Option.fromNullOr(found);

  if (Option.isNone(object)) {
    return invalidReceipt({ reason: 'The installed tool result is missing' });
  }

  const encoded = await object.value.text();
  const digest = createHash('sha256').update(encoded).digest('hex');

  if (digest !== purpose.resultDigest) {
    return invalidReceipt({ reason: 'The installed tool result digest changed' });
  }

  const event = await Schema.decodeUnknownPromise(InstalledToolResultJson)(encoded);

  return { toolId: purpose.toolId, generation: result.generation, event };
}

type InvalidReceipt = { readonly reason: string };

function invalidReceipt({ reason }: InvalidReceipt): never {
  const error = new InstalledToolReceiptInvalid({ reason });
  const failure = Result.fail(error);

  return Result.getOrThrow(failure);
}

export function readInstalledToolCheckpoint({ store, ...identity }: ReadInput): FileCheckpointResult {
  const operationId = operation(identity);
  const result = store.installedToolCheckpointResult({ operationId });

  return Option.getOrElse(result, () => FileCheckpointResult.cases.Unallocated.make({}));
}

function assertNoPendingCheckpoint({ store, workId }: Pick<ReceiptInput, 'store' | 'workId'>): void {
  const current = store.workspace().checkpoint;

  const active = Option.exists(current, (checkpoint) => {
    const { purpose } = checkpoint;

    return FileCheckpointPurpose.guards.InstalledTool(purpose) && purpose.workId === workId;
  });

  if (active) {
    return invalidReceipt({ reason: 'The lost work has a checkpoint still in progress' });
  }
}

export async function reconcileInstalledTool({
  store,
  workspace,
  isAccepted,
  ...identity
}: DeliveryInput): Promise<void> {
  const operationId = operation(identity);
  const expected = FileCheckpointPurpose.cases.InstalledTool.make({ operationId, ...identity });
  const receipt = store.readFileCheckpoint({ purpose: expected });

  if (Option.isNone(receipt)) {
    return;
  }

  const purpose = Option.getOrUndefined(receipt.value.purpose);

  if (
    !FileCheckpointResult.guards.Committed(receipt.value.result) ||
    purpose?._tag !== 'InstalledTool' ||
    purpose.workId !== identity.workId ||
    purpose.toolId !== identity.toolId ||
    purpose.resultDigest !== identity.resultDigest
  ) {
    return invalidReceipt({ reason: 'The accepted result does not match the saved tool result' });
  }

  if (!isAccepted) {
    return;
  }

  store.markInstalledToolDelivered({ operationId });

  const { bucket, owner } = workspace;
  const key = receiptKey({ owner, workId: identity.workId, operationId });

  await bucket.delete(key);
}
