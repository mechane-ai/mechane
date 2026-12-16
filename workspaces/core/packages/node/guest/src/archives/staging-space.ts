import { BYTES_PER_MEBIBYTE } from '@mechane/records';
import { CheckpointFailureClass } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Result } from 'effect';
import { statfs } from 'node:fs/promises';
import { WorkspaceFailed } from '../errors.ts';

// Keep room for the tar cursor, filesystem metadata and recovery after a refused save.
const STAGING_RESERVE_BYTES = 64 * BYTES_PER_MEBIBYTE;

type StagingInput = Pick<WorkspaceFailed, 'generation' | 'step'> & {
  readonly directory: string;
  readonly bytes: number;
};

export async function requireStagingSpace({ generation, step, directory, bytes }: StagingInput): Promise<void> {
  const promise = statfs(directory, { bigint: true });
  const measured = await capturePromise({ promise });
  const failureClass = CheckpointFailureClass.StagingDisk;
  const failure = { generation, step, reason: failureClass };

  const checked = Result.mapError(measured, () => new WorkspaceFailed({ ...failure, evidence: { failureClass } }));

  const { bavail, bsize } = Result.getOrThrow(checked);
  const availableBytes = Number(bavail * bsize);
  const limitBytes = Math.max(0, availableBytes - STAGING_RESERVE_BYTES);

  if (bytes > limitBytes) {
    const evidence = { failureClass, bytes, limitBytes };
    const refused = Result.fail(new WorkspaceFailed({ ...failure, evidence }));

    Result.getOrThrow(refused);
  }
}
