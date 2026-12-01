import { HttpMethod, HttpStatusCode } from '@mechane/records';
import type { WorkspaceRestoration, WorkspaceSnapshot } from '@mechane/sandbox-store';
import type { SandboxArchive } from '@mechane/sandbox-wire';
import { WorkspaceStep } from '@mechane/sandbox-wire';
import { Option } from 'effect';
import type { GuestConnection, WorkspaceProviderStepInput } from '../../types.ts';
import { workspaceRequest } from '../workspace-request.ts';
import { isCurrentRestoration } from './current-restoration.ts';
import { readSnapshotPart } from './read-snapshot-part.ts';

type CopySnapshotPartInput = WorkspaceProviderStepInput & {
  readonly guest: GuestConnection;
  readonly snapshot: WorkspaceSnapshot;
  readonly restoration: WorkspaceRestoration;
  readonly part: number;
};

/** Copies one immutable part while its original batch retains the restore cursor. */
export async function copySnapshotPart({
  store,
  workspace,
  guest,
  snapshot,
  restoration,
  part,
}: CopySnapshotPartInput): Promise<boolean> {
  const { generation } = snapshot;
  const { machineId } = restoration;
  const { archive } = snapshot;
  const body = await readRestorePart({ workspace, snapshot, part, archive });
  const selectedPart = Option.some(part);

  if (!isCurrentRestoration({ store, restoration })) {
    return false;
  }

  const lease = Option.none();

  const response = await workspaceRequest({
    guest,
    machineId,
    generation,
    step: WorkspaceStep.Part,
    part: selectedPart,
    lease,
    init: { method: HttpMethod.Put, body },
  });

  return response.status === HttpStatusCode.Ok;
}

type ReadRestorePartInput = Pick<CopySnapshotPartInput, 'workspace' | 'snapshot' | 'part'> & {
  readonly archive: SandboxArchive;
};

/** Maps a logical restore index to the part under its original generation key. */
async function readRestorePart({ workspace, snapshot, archive, part }: ReadRestorePartInput): Promise<ArrayBuffer> {
  if ('baseline' in archive) {
    const { baseline } = archive;

    if (part < baseline.parts) {
      const source = { generation: baseline.generation, parent: Option.none(), archive: baseline };

      return await readSnapshotPart({ workspace, snapshot: source, part });
    }

    return await readSnapshotPart({ workspace, snapshot, part: part - baseline.parts });
  }

  return await readSnapshotPart({ workspace, snapshot, part });
}
