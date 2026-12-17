import { HttpMethod, HttpStatusCode } from '@mechane/records';
import type { WorkspaceRestoration, WorkspaceSnapshot } from '@mechane/sandbox-store';
import { workspaceRestorePart, WorkspaceStep } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { DateTime, Option, Result, Schema } from 'effect';
import { currentStartupDeadline } from '../../machines/machine-admission.ts';
import type { GuestConnection, WorkspaceProviderStepInput } from '../../types.ts';
import { isInterruptedWorkspaceRequest } from '../is-interrupted-workspace-request.ts';
import { workspaceRequest } from '../workspace-request.ts';
import { isCurrentRestoration } from './current-restoration.ts';
import { readSnapshotPart } from './read-snapshot-part.ts';

type CopySnapshotPartInput = Pick<WorkspaceProviderStepInput, 'store' | 'workspace'> & {
  readonly guest: GuestConnection;
  readonly snapshot: WorkspaceSnapshot;
  readonly restoration: WorkspaceRestoration;
  readonly canReplay: boolean;
  readonly part: number;
  readonly deadline: DateTime.Utc;
};

const ConnectionLoss = { Reset: 'ECONNRESET', Timeout: 'ETIMEDOUT' } as const;
const R2_INTERNAL_ERROR = 10001;
const InterruptedRead = Schema.Struct({
  code: Schema.optionalKey(Schema.Union([Schema.Enum(ConnectionLoss), Schema.Literal(R2_INTERNAL_ERROR)])),
  retryable: Schema.optionalKey(Schema.Literal(true)),
}).check(Schema.makeFilter(({ code, retryable: isRetryable }) => typeof code === 'string' || isRetryable === true));

type CanRetryReadInput = Pick<CopySnapshotPartInput, 'store' | 'restoration' | 'deadline'>;

function canRetryRead({ store, restoration, deadline }: CanRetryReadInput): boolean {
  if (!isCurrentRestoration({ store, restoration })) {
    return false;
  }

  const expiresAt = currentStartupDeadline({ store, machineId: restoration.machineId });
  const now = DateTime.nowUnsafe();

  return Option.exists(expiresAt, (end) => DateTime.isLessThan(now, end)) && DateTime.isLessThan(now, deadline);
}

type ReadForRestoreInput = Pick<CopySnapshotPartInput, 'workspace' | 'snapshot' | 'part'> & CanRetryReadInput;
type RestoreBody = { readonly body: ArrayBuffer; readonly wasRetried: boolean };

async function readForRestore({
  workspace,
  snapshot,
  part,
  store,
  restoration,
  deadline,
}: ReadForRestoreInput): Promise<RestoreBody> {
  const source = workspaceRestorePart({ snapshot, part });
  const input = { workspace, ...source };
  const promise = readSnapshotPart(input);
  const first = await capturePromise({ promise });

  if (
    Result.isFailure(first) &&
    Schema.is(InterruptedRead)(first.failure) &&
    canRetryRead({ store, restoration, deadline })
  ) {
    const body = await readSnapshotPart(input);

    return { body, wasRetried: true };
  }

  const body = Result.getOrThrow(first);

  return { body, wasRetried: false };
}

/** Copies one immutable part while its original batch retains the restore cursor. */
export async function copySnapshotPart({
  store,
  workspace,
  guest,
  snapshot,
  restoration,
  canReplay,
  part,
  deadline,
}: CopySnapshotPartInput): Promise<boolean> {
  const { generation } = snapshot;
  const { machineId } = restoration;
  const { body, wasRetried } = await readForRestore({ workspace, snapshot, part, store, restoration, deadline });

  if (wasRetried && !canRetryRead({ store, restoration, deadline })) {
    return false;
  }

  if (!wasRetried && !isCurrentRestoration({ store, restoration })) {
    return false;
  }

  const selectedPart = Option.some(part);
  const lease = Option.none();

  const promise = workspaceRequest({
    guest,
    machineId,
    generation,
    step: WorkspaceStep.Part,
    part: selectedPart,
    lease,
    init: { method: HttpMethod.Put, body },
  });

  const sent = await capturePromise({ promise });

  if (canReplay && Result.isFailure(sent) && isInterruptedWorkspaceRequest({ cause: sent.failure })) {
    return false;
  }

  const response = Result.getOrThrow(sent);

  return response.status === HttpStatusCode.Ok;
}
