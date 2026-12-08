import { CredentialsFailed, CredentialsStep } from '@mechane/cli-kernel';
import { SHA256_PATTERN } from '@mechane/records';
import { Effect, Schema, Stream } from 'effect';

const REVIEW_HANDLE_MAX_BYTES = 128;
const HANDLE_PATTERN = Schema.isPattern(SHA256_PATTERN);
const ReviewHandle = Schema.String.check(HANDLE_PATTERN);

type ReviewInputBytes = { readonly received: Buffer; readonly chunk: unknown; readonly failure: CredentialsFailed };

const combineReviewBytes = Effect.fn('combineReviewBytes')(function* ({
  received,
  chunk,
  failure,
}: ReviewInputBytes): Effect.fn.Return<Buffer, CredentialsFailed> {
  if (!Buffer.isBuffer(chunk) || received.length + chunk.length > REVIEW_HANDLE_MAX_BYTES) {
    return yield* failure;
  }

  return Buffer.concat([received, chunk]);
});

export const readWakeReviewHandle = Effect.fn('readWakeReviewHandle')(function* (): Effect.fn.Return<
  string,
  CredentialsFailed
> {
  const failure = new CredentialsFailed({
    step: CredentialsStep.Decode,
    path: 'stdin',
    reason: 'Pass the review handle returned for this request on standard input',
  });

  if (process.stdin.isTTY) {
    return yield* failure;
  }

  const input: AsyncIterable<unknown> = process.stdin;
  const inputStream = Stream.fromAsyncIterable(input, () => failure);

  function empty(): Buffer {
    return Buffer.alloc(0);
  }

  const bytes = yield* Stream.runFoldEffect(inputStream, empty, (received, chunk) =>
    combineReviewBytes({ received, chunk, failure }),
  );

  const text = bytes.toString('utf8').trim();

  return yield* Schema.decodeUnknownEffect(ReviewHandle)(text).pipe(Effect.mapError(() => failure));
});
