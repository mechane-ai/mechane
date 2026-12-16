import { RequestInvalid } from '@mechane/protocol';
import { HttpMethod, HttpStatusCode } from '@mechane/records';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readJsonBody, RequestBodyTooLarge } from '../src/http/body.ts';
import { respondFailure } from '../src/http/failure.ts';
import { managedFailure } from '../src/managed/failure.ts';

void test('managed requests distinguish oversized and invalid bodies with identical diagnostics', async () => {
  const request = new Request('https://mechane.example.test/', { method: HttpMethod.Post, body: '{}' });

  await assert.rejects(readJsonBody(request, 1), RequestBodyTooLarge);

  const reason = 'Body limit reached';
  const failure = new RequestBodyTooLarge({ reason });
  const oversized = managedFailure(failure, request, 'req_test');
  const invalid = managedFailure(new RequestInvalid({ reason }), request, 'req_test');

  assert.equal(oversized.status, HttpStatusCode.PayloadTooLarge);
  assert.partialDeepStrictEqual(await oversized.json(), { error: { type: 'request_too_large' } });
  assert.equal(invalid.status, HttpStatusCode.BadRequest);
  assert.equal(respondFailure({ failure, request }).status, HttpStatusCode.BadRequest);
});
