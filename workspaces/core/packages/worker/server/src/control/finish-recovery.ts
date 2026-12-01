import { reportRecoveryFailure } from '../http/failure.ts';

type Recovery = { readonly step: string; readonly work: Promise<unknown> };

type BatchRecovery<Target> = {
  readonly targets: ReadonlyArray<Target>;
  readonly concurrency: number;
  readonly step: (target: Target) => string;
  readonly work: (target: Target) => Promise<unknown>;
  readonly failureMessage: string;
};

/** Wait for sibling scans to finish before their shared database connection can close. */
export async function finishRecovery(scans: ReadonlyArray<Recovery>): Promise<void> {
  const failed: Array<string> = [];

  await Promise.all(
    scans.map(async ({ step, work }) => {
      try {
        await work;
      } catch (failure) {
        reportRecoveryFailure(step, failure);
        failed.push(step);
      }
    }),
  );

  if (failed.length > 0) {
    throw new Error(`Recovery failed in ${failed.join(', ')}`);
  }
}

/** Run recovery targets in bounded batches, throwing once after every batch settles if any failed. */
export async function finishRecoveryBatches<Target>({
  targets,
  concurrency,
  step,
  work,
  failureMessage,
}: BatchRecovery<Target>): Promise<void> {
  let hasFailure = false;

  for (let offset = 0; offset < targets.length; offset += concurrency) {
    try {
      await finishRecovery(
        targets.slice(offset, offset + concurrency).map((target) => ({ step: step(target), work: work(target) })),
      );
    } catch {
      hasFailure = true;
    }
  }

  if (hasFailure) {
    throw new Error(failureMessage);
  }
}
