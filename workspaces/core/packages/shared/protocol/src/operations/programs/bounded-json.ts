import type { Bytes } from '@mechane/records';
import { Result, Schema } from 'effect';

type JsonLimit = { readonly maxBytes: Bytes };

export function boundedJson({ maxBytes }: JsonLimit): typeof Schema.Json {
  return Schema.Json.check(
    Schema.makeFilter(
      (value) => {
        // A deeply nested but small JSON value can exceed the engine's serialization stack.
        const text = Result.try(() => JSON.stringify(value));

        return Result.isSuccess(text) && new TextEncoder().encode(text.success).byteLength <= maxBytes;
      },
      { expected: `JSON of at most ${maxBytes} bytes` },
    ),
  );
}
