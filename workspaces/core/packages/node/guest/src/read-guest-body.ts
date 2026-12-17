import type { Bytes } from '@mechane/records';
import { Effect } from 'effect';
import type { IncomingMessage } from 'node:http';
import { finished } from 'node:stream';

const INTERRUPTED = { message: 'guest request body was interrupted' } as const;

/** A byte limit and the caller's errors for an oversized or interrupted request. */
type ReadGuestBodyInput<Failure> = {
  readonly request: IncomingMessage;
  readonly maximumBytes: Bytes;
  readonly onLimit: () => Failure;
  readonly onError: (error: Pick<Error, 'message'>) => Failure;
};

/** Buffers at most the caller's byte limit and destroys the request as soon as that limit is exceeded. */
export const readGuestBody = Effect.fn('readGuestBody')(function* <Failure>(
  input: ReadGuestBodyInput<Failure>,
): Effect.fn.Return<Buffer, Failure> {
  const { request, maximumBytes, onLimit, onError } = input;

  return yield* Effect.callback<Buffer, Failure>((resume) => {
    // A queued request can lose its connection before the guest starts reading.
    if (!request.readable || request.socket.destroyed) {
      return resume(Effect.fail(onError(INTERRUPTED)));
    }

    const chunks: Array<Buffer> = [];
    const state = { bytes: 0 };

    function keepChunk(chunk: Buffer): void {
      state.bytes += chunk.byteLength;

      if (state.bytes > maximumBytes) {
        request.destroy();
      } else {
        chunks.push(chunk);
      }
    }

    const settle: Parameters<typeof finished>[1] = (error) => {
      cleanup();
      request.off('data', keepChunk);

      if (state.bytes > maximumBytes) {
        return resume(Effect.fail(onLimit()));
      }

      if (error != null || !request.complete) {
        return resume(Effect.fail(onError(error ?? INTERRUPTED)));
      }

      const body = Buffer.concat(chunks);

      resume(Effect.succeed(body));
    };

    const cleanup = finished(request, settle);

    request.on('data', keepChunk);

    return Effect.sync(() => {
      request.destroy();
    });
  });
});
