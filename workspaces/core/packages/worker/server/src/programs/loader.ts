import {
  PROGRAM_OUTPUT_MAX_BYTES,
  PROGRAM_SOURCE_MAX_BYTES,
  ProgramInput,
  ProgramOutput,
  RequestInvalid,
  ServiceUnavailable,
} from '@mechane/protocol';
import { HttpMethod, HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { readTextBody } from '../http/body.ts';

const PROGRAM_TIMEOUT_MS = 5000;

// A static import would run top-level program code before disabling the child's console.
const ENTRYPOINT = `
  Object.defineProperty(globalThis, 'console', {
    value: new Proxy(Object.create(null), { get: () => () => {} }),
  });
  Object.defineProperty(globalThis, 'caches', { value: undefined });

  const Reply = Response;
  const encoder = new TextEncoder();
  const encode = encoder.encode.bind(encoder);
  const maxBytes = ${PROGRAM_OUTPUT_MAX_BYTES};
  const stringify = JSON.stringify;
  const finite = Number.isFinite;

  function jsonValue(key, value) {
    if (typeof value === 'number' && !finite(value)) throw new TypeError();
    if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') throw new TypeError();
    return value;
  }

  export default {
    async fetch(request) {
      try {
        const input = await request.json();
        const { default: run } = await import('./program.js');
        const text = stringify(await run(input), jsonValue);
        if (text.length > maxBytes) throw new RangeError();
        const bytes = encode(text);
        if (bytes.byteLength > maxBytes) throw new RangeError();
        return new Reply(bytes);
      } catch {
        return new Reply(null, { status: ${HttpStatusCode.BadRequest} });
      }
    }
  };
`;

type ProgramInvocation = {
  readonly loader: WorkerLoader | undefined;
  readonly source: string;
  readonly input: ProgramInput;
};

const failure = { output: null, error: 'execution_failed' } as const;

export async function runProgram({ loader, source, input }: ProgramInvocation) {
  if (loader === undefined) {
    throw new ServiceUnavailable({ reason: 'The program loader is unavailable' });
  }

  if (new TextEncoder().encode(source).byteLength > PROGRAM_SOURCE_MAX_BYTES) {
    throw new RequestInvalid({ reason: 'The program exceeds the source limit' });
  }

  try {
    const body = JSON.stringify(Schema.decodeUnknownSync(ProgramInput)(input));
    const signal = AbortSignal.timeout(PROGRAM_TIMEOUT_MS);

    // Even identical revisions must not share globals between executions.
    const worker = loader.load({
      compatibilityDate: '2026-10-28',
      mainModule: 'entrypoint.js',
      modules: { 'entrypoint.js': ENTRYPOINT, 'program.js': source },
      globalOutbound: null,
      limits: { cpuMs: 100, subRequests: 0 },
    });

    const response = await worker
      .getEntrypoint()
      .fetch('https://program.invalid/', { method: HttpMethod.Post, body, redirect: 'manual', signal });

    if (!response.ok) return failure;

    // The child shares its globals with the program. Enforce the byte limit again on the host.
    const output = await readTextBody(response, PROGRAM_OUTPUT_MAX_BYTES, 'strict');

    return { output: Schema.decodeUnknownSync(Schema.fromJsonString(ProgramOutput))(output), error: null };
  } catch {
    // Guest exceptions can contain private input. Keep only the failure code.
    return failure;
  }
}
