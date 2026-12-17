import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';

const DEFAULT_RESPONSE_MAX_BYTES = 1_048_576;

export async function readBoundedText(response: Response, maximumBytes: number): Promise<string> {
  if (response.body === null) {
    throw new Error('The service returned no response body');
  }

  const stream: ReadableStream<unknown> = response.body;
  const reader = stream.getReader();
  const fragments: Array<string> = [];
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  const bytes = { count: 0 };

  try {
    const current = { chunk: await reader.read() };

    while (!current.chunk.done) {
      const chunk = Schema.decodeUnknownSync(Schema.Uint8Array)(current.chunk.value);
      bytes.count += chunk.byteLength;

      if (bytes.count > maximumBytes) {
        throw new Error('The service response exceeds the tool limit');
      }

      if (chunk.byteLength > 0) {
        fragments.push(decoder.decode(chunk, { stream: true }));
      }

      current.chunk = await reader.read();
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }

  fragments.push(decoder.decode());

  return fragments.join('');
}

export async function readBoundedJson(response: Response, maximumBytes = DEFAULT_RESPONSE_MAX_BYTES): Promise<unknown> {
  const body = await readBoundedText(response, maximumBytes);

  try {
    return JSON.parse(body);
  } catch {
    throw new Error('The service returned invalid JSON');
  }
}

export async function rejectRedirect(response: Response): Promise<void> {
  if (response.status >= HttpStatusCode.MultipleChoices && response.status < HttpStatusCode.BadRequest) {
    await response.body?.cancel();

    throw new TypeError('Redirects are not allowed for service requests');
  }
}
