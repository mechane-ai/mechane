import { HttpStatusCode } from '@mechane/records';
import { ManagedSandboxResponseError } from '@mechane/runtime';
import { setTimeout as delay } from 'node:timers/promises';

export const SANDBOX_PROGRESS_WINDOW_MS = 20_000;
const INITIAL_PROBE_DELAY_MS = 250;
const PROBE_DELAY_MAX_MS = 4000;

// A live checkpoint or restore can span several provider observations of one generation.
export async function awaitInstalledProgress<Result>(operation: () => Promise<Result>): Promise<Result> {
  const deadlineMs = performance.now() + SANDBOX_PROGRESS_WINDOW_MS;
  let retryDelayMs = INITIAL_PROBE_DELAY_MS;

  for (;;) {
    try {
      return await operation();
    } catch (error) {
      if (!(error instanceof ManagedSandboxResponseError) || error.status !== HttpStatusCode.Unavailable) {
        throw error;
      }

      if (performance.now() + retryDelayMs >= deadlineMs) {
        throw error;
      }

      await delay(retryDelayMs);

      if (performance.now() >= deadlineMs) {
        throw error;
      }
    }

    retryDelayMs = Math.min(PROBE_DELAY_MAX_MS, retryDelayMs + retryDelayMs);
  }
}
