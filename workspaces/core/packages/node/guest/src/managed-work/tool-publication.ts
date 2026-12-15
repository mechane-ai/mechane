import { DEFAULT_MAX_IDLE_MS } from '@anthropic-ai/sdk/lib/environments/index';
import { HttpStatusCode } from '@mechane/records';
import { capturePromise } from '@mechane/utilities';
import { Option, Result } from 'effect';

const RETRYABLE_CLIENT_ERRORS: ReadonlySet<number> = new Set([
  HttpStatusCode.RequestTimedOut,
  HttpStatusCode.Conflict,
  HttpStatusCode.TooManyRequests,
]);

type Publication = { readonly send: () => Promise<Response> };
type WorkerLifetime = { readonly lifetime: AbortController };
export type PublicationGuard = {
  readonly requirePublication: () => void;
  readonly publish: (input: Publication) => Promise<Response>;
};

export function publicationGuard({ lifetime }: WorkerLifetime): PublicationGuard {
  let pending = Option.none<NodeJS.Timeout>();

  function clear(): void {
    if (Option.isSome(pending)) {
      clearTimeout(pending.value);
      pending = Option.none();
    }
  }

  lifetime.signal.addEventListener('abort', clear, { once: true });

  return {
    // The SDK dispatches serially. On reconnect it can run an unanswered call again.
    requirePublication() {
      if (Option.isSome(pending)) {
        lifetime.abort();
      }
    },
    async publish({ send }) {
      clear();
      const promise = send();
      const result = await capturePromise({ promise });

      if (Result.isSuccess(result)) {
        const { ok, status } = result.success;
        const isClientError = status >= HttpStatusCode.BadRequest && status < HttpStatusCode.InternalServerError;

        if (ok) {
          return result.success;
        }

        if (isClientError && !RETRYABLE_CLIENT_ERRORS.has(status)) {
          lifetime.abort();
          return result.success;
        }
      }

      // The SDK disarms its idle clock while a result is outstanding. Bound only the gap between retries.
      if (!lifetime.signal.aborted) {
        const timer = setTimeout(() => lifetime.abort(), DEFAULT_MAX_IDLE_MS).unref();
        pending = Option.some(timer);
      }

      return Result.getOrThrow(result);
    },
  };
}
