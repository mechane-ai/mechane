import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { Option } from 'effect';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createConsoleHandler } from '../src/console/handler.ts';

const WASM_MAGIC_HEADER = '\0asm';
const EXPECTED_CACHE_CONTROL = 'public, max-age=31536000, immutable';

void test('console handler serves hashed wasm assets with application/wasm content type', async () => {
  const consoleRoute = createConsoleHandler({
    assets: {
      fetch: async () =>
        new Response(WASM_MAGIC_HEADER, {
          status: HttpStatusCode.Ok,
          headers: { [HttpHeader.ContentType]: MediaType.OctetStream },
        }),
    },
  });

  const request = new Request('https://mechane.example.test/console/assets/wa-sqlite-Ba70bhIr.wasm', {
    method: HttpMethod.Get,
  });

  const rawResponse = await consoleRoute(request);
  const maybeResponse = Option.fromNullishOr(rawResponse);
  const hasResponse = Option.isSome(maybeResponse);

  assert.equal(hasResponse, true);

  if (Option.isNone(maybeResponse)) {
    return;
  }

  const response = maybeResponse.value;
  const contentType = response.headers.get(HttpHeader.ContentType);
  const cacheControl = response.headers.get(HttpHeader.CacheControl);

  assert.equal(response.status, HttpStatusCode.Ok);
  assert.equal(contentType, MediaType.WebAssembly);
  assert.equal(cacheControl, EXPECTED_CACHE_CONTROL);
});
