import { HttpMethod, HttpStatusCode } from '@mechane/records';
import type { WorkspaceRestoration, WorkspaceSnapshot } from '@mechane/sandbox-store';
import { workspaceRestorePart, WorkspaceStep } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Option, Result } from 'effect';
import type { GuestConnection, WorkspaceProviderStepInput } from '../../types.ts';
import { isInterruptedWorkspaceRequest } from '../is-interrupted-workspace-request.ts';
import { workspaceRequest } from '../workspace-request.ts';
import { isCurrentRestoration } from './current-restoration.ts';
import { readSnapshotPart } from './read-snapshot-part.ts';

type CopySnapshotPartInput = WorkspaceProviderStepInput & {
  readonly guest: GuestConnection;
  readonly snapshot: WorkspaceSnapshot;
  readonly restoration: WorkspaceRestoration;
  readonly canReplay: boolean;
  readonly part: number;
};

/** Copies one immutable part while its original batch retains the restore cursor. */
export async function copySnapshotPart({
  store,
  workspace,
  guest,
  snapshot,
  restoration,
  canReplay,
  part,
}: CopySnapshotPartInput): Promise<boolean> {
  const { generation } = snapshot;
  const { machineId } = restoration;
  const source = workspaceRestorePart({ snapshot, part });
  const body = await readSnapshotPart({ workspace, ...source });
  const selectedPart = Option.some(part);

  if (!isCurrentRestoration({ store, restoration })) {
    return false;
  }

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
