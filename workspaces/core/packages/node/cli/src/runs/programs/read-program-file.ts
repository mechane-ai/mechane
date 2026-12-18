import { ProgramFileInvalid } from '@mechane/cli-kernel';
import type { Bytes } from '@mechane/records';
import { Effect, Schema } from 'effect';
import { createReadStream } from 'node:fs';
import { buffer } from 'node:stream/consumers';

type ProgramFile<Value> = {
  readonly file: string;
  readonly maxBytes: Bytes;
  readonly schema: Schema.Codec<Value, string>;
  readonly format: string;
};

export const readProgramFile = Effect.fn('readProgramFile')(function* <Value>({
  file,
  maxBytes,
  schema,
  format,
}: ProgramFile<Value>): Effect.fn.Return<Value, ProgramFileInvalid> {
  // The inclusive end reads one extra byte so an oversized file cannot become a valid truncated revision.
  const stream = createReadStream(file, { end: maxBytes });
  const contents = yield* Effect.tryPromise({
    try: () => buffer(stream),
    catch: () => new ProgramFileInvalid({ reason: `Could not read ${format} file` }),
  });

  if (contents.byteLength > maxBytes) {
    return yield* new ProgramFileInvalid({ reason: `${format} file exceeds ${maxBytes} bytes` });
  }

  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const reason = `Provide a valid UTF-8 ${format} file`;
  const text = yield* Effect.try({
    try: () => decoder.decode(contents),
    catch: () => new ProgramFileInvalid({ reason }),
  });

  return yield* Schema.decodeUnknownEffect(schema)(text).pipe(
    Effect.mapError(() => new ProgramFileInvalid({ reason })),
  );
});
