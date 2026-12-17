import { HttpHeader, HttpMethod, MediaType } from '@mechane/records';
import { captureBefore } from '@mechane/utilities';
import { Data, Duration, Option, Result, Schema } from 'effect';
import { AGENT_SLOT_URL, agentSlotName } from './identity.ts';
import { AgentSlotScope, SlotErrorPayload } from './protocol.ts';
import type { SlotNamespace } from './protocol.ts';

const SLOT_REQUEST_TIMEOUT = Duration.seconds(5);

export class SlotTransportFailure extends Data.TaggedError('SlotTransportFailure')<{ readonly cause: unknown }> {
  readonly retryable = true;
}

const isPermanentFailure = Schema.is(
  Schema.Union([
    Schema.Struct({ retryable: Schema.Literal(false) }),
    Schema.Struct({ overloaded: Schema.Literal(true) }),
    Schema.Struct({ remote: Schema.Literal(true) }),
    Schema.Struct({ name: Schema.Literal('AbortError') }),
  ]),
);
const isRetryableFailure = Schema.is(Schema.Struct({ retryable: Schema.Literal(true) }));

export type SlotClientInput = { readonly namespace: Pick<SlotNamespace, 'getByName'>; readonly scope: AgentSlotScope };
type SlotRequest = Pick<SlotClientInput, 'namespace'> & {
  readonly name: string;
  readonly method: string;
  readonly body: string;
  readonly signal: AbortSignal;
};

async function fetchSlot({ namespace, name, method, body, signal }: SlotRequest): Promise<Response> {
  const canReplay = method === 'epoch' || method === 'register' || method === 'withdraw' || method === 'release';

  async function send(): Promise<Response> {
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
      if (isPermanentFailure(cause) || cause instanceof DOMException) {
        throw cause;
      }

      if (method === 'claim' || canReplay || isRetryableFailure(cause)) {
        throw new SlotTransportFailure({ cause });
      }

      throw cause;
    }
  }

  try {
    return await send();
  } catch (error) {
    if (!canReplay || !(error instanceof SlotTransportFailure)) {
      throw error;
    }

    // A lost reply can leave the stub broken. Retry the same read or fenced operation once on a fresh stub.
    return await send();
  }
}

async function requestSlot<T>(request: SlotRequest, output: Schema.Codec<T, unknown>): Promise<T> {
  const response = await fetchSlot(request);

  if (!response.ok) {
    const parsed = Schema.decodeUnknownResult(SlotErrorPayload)(await response.json());

    if (parsed._tag === 'Success') {
      throw new Error(parsed.success.reason);
    }

    throw new Error('The agent slot returned an unexpected error');
  }

  return Schema.decodeUnknownSync(output)(await response.json());
}

export function slotTransport({ namespace, scope }: SlotClientInput) {
  const validated = Schema.decodeUnknownSync(AgentSlotScope)(scope);
  const name = agentSlotName(validated);

  async function call<T>(method: string, input: unknown, output: Schema.Codec<T, unknown>): Promise<T> {
    const body = JSON.stringify({ scope: validated, method, input });
    const stop = new AbortController();
    // Admission can hold a policy lock. One deadline covers both stubs and the full response body.
    const promise = requestSlot({ namespace, name, method, body, signal: stop.signal }, output);
    const outcome = await captureBefore({ promise, span: SLOT_REQUEST_TIMEOUT });

    if (Option.isNone(outcome)) {
      stop.abort();

      throw new SlotTransportFailure({ cause: new Error('Agent slot request timed out') });
    }

    if (Result.isFailure(outcome.value)) {
      throw outcome.value.failure;
    }

    return outcome.value.success;
  }

  return call;
}
