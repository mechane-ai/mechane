import { HttpHeader, HttpMethod, MediaType } from '@mechane/records';
import { captureBefore } from '@mechane/utilities';
import { Data, Duration, Option, Result, Schema } from 'effect';
import { AGENT_SLOT_URL, agentSlotName } from './identity.ts';
import { AgentSlotScope, SlotErrorPayload } from './protocol.ts';

const SLOT_REQUEST_TIMEOUT = Duration.seconds(5);
const REPLAYABLE_METHODS: ReadonlySet<string> = new Set(['register', 'epoch', 'withdraw', 'release']);

export class SlotTransportFailure extends Data.TaggedError('SlotTransportFailure')<{ readonly cause: unknown }> {
  readonly retryable = true;
}

const hasPermanentMarker = Schema.is(
  Schema.Union([
    Schema.Struct({ retryable: Schema.Literal(false) }),
    Schema.Struct({ overloaded: Schema.Literal(true) }),
    Schema.Struct({ remote: Schema.Literal(true) }),
    Schema.Struct({ name: Schema.Literals(['AbortError', 'SyntaxError', 'URIError', 'SchemaError']) }),
  ]),
);
const isRetryableFailure = Schema.is(Schema.Struct({ retryable: Schema.Literal(true) }));

type SlotDirectory = { readonly getByName: (name: string) => Pick<DurableObjectStub, 'fetch'> };
export type SlotClientInput = { readonly namespace: SlotDirectory; readonly scope: AgentSlotScope };
type SlotRequest = Pick<SlotClientInput, 'namespace'> & {
  readonly name: string;
  readonly method: string;
  readonly body: string;
  readonly signal: AbortSignal;
};

function isPermanentFailure(cause: unknown): boolean {
  return hasPermanentMarker(cause) || cause instanceof DOMException || Schema.isSchemaError(cause);
}

async function fetchSlot({ namespace, name, method, body, signal }: SlotRequest): Promise<Response> {
  signal.throwIfAborted();
  const pending = namespace
    .getByName(name)
    .fetch(AGENT_SLOT_URL, {
      method: HttpMethod.Post,
      headers: { [HttpHeader.ContentType]: MediaType.Json },
      body,
      signal,
    });

  try {
    return await pending;
  } catch (cause) {
    if (isPermanentFailure(cause)) {
      throw cause;
    }

    if (method === 'claim' || REPLAYABLE_METHODS.has(method) || isRetryableFailure(cause)) {
      throw new SlotTransportFailure({ cause });
    }

    throw cause;
  }
}

async function replayOnce<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (isPermanentFailure(error) || !isRetryableFailure(error)) {
      throw error;
    }

    return await send();
  }
}

async function withinDeadline<T>(send: (signal: AbortSignal) => Promise<Response>, output: Schema.Codec<T, unknown>) {
  const stop = new AbortController();
  const reply = { isRejected: false };

  async function receive(): Promise<T> {
    const response = await send(stop.signal);

    if (!response.ok) {
      reply.isRejected = true;

      const parsed = Schema.decodeUnknownResult(SlotErrorPayload)(await response.json());

      if (parsed._tag === 'Success') {
        throw new Error(parsed.success.reason);
      }

      throw new Error('The agent slot returned an unexpected error');
    }

    return Schema.decodeUnknownSync(output)(await response.json());
  }

  const promise = receive();
  const outcome = await captureBefore({ promise, span: SLOT_REQUEST_TIMEOUT });

  if (Option.isNone(outcome)) {
    stop.abort();

    if (reply.isRejected) {
      throw new Error('The agent slot rejected the request');
    }

    throw new SlotTransportFailure({ cause: new Error('Agent slot request timed out') });
  }

  if (Result.isFailure(outcome.value)) {
    const cause = outcome.value.failure;

    // Losing a rejection's body cannot turn a known refusal into a retryable operation.
    if (reply.isRejected && isRetryableFailure(cause)) {
      throw new Error('The agent slot rejected the request', { cause });
    }

    throw cause;
  }

  return outcome.value.success;
}

export function slotTransport({ namespace, scope }: SlotClientInput) {
  const validated = Schema.decodeUnknownSync(AgentSlotScope)(scope);
  const name = agentSlotName(validated);

  async function call<T>(method: string, input: unknown, output: Schema.Codec<T, unknown>): Promise<T> {
    const body = JSON.stringify({ scope: validated, method, input });

    function send(signal: AbortSignal) {
      return fetchSlot({ namespace, name, method, body, signal });
    }

    // Registration precedes admission. The same generation remains safe after a lost acknowledgement.
    if (method === 'register') {
      return await replayOnce(() => withinDeadline(send, output));
    }

    // An epoch check can hold a policy lock. Both stubs and the response body share its deadline.
    if (REPLAYABLE_METHODS.has(method)) {
      return await withinDeadline((signal) => replayOnce(() => send(signal)), output);
    }

    return await withinDeadline(send, output);
  }

  return call;
}
