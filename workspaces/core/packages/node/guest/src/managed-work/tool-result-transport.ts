import type { ModelToolCallId } from '@mechane/records';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import {
  INSTALLED_TOOL_CHECKPOINT,
  installedComputerPath,
  InstalledToolResult,
  installedToolResultId,
  InstalledToolResultKind,
  SandboxCheckpointResult,
  WORKSPACE_RESTORE_SECONDS,
} from '@mechane/sandbox-wire';
import type { ManagedWorkerClaim } from '@mechane/sandbox-wire';
import { Duration, Option, Result, Schema } from 'effect';
import { setTimeout as delay } from 'node:timers/promises';
import { publicationGuard } from './tool-publication.ts';
import type { PublicationGuard } from './tool-publication.ts';

const POLL_INTERVAL = Duration.millis(250);
const CHECKPOINT_WAIT = Duration.seconds(WORKSPACE_RESTORE_SECONDS);
const ResultEvents = Schema.Array(InstalledToolResultKind);
const EventStamp = Schema.Struct({
  id: Schema.NonEmptyString,
  processed_at: Schema.OptionFromNullOr(Schema.NonEmptyString),
});
const SuccessfulEvents = Schema.Array(InstalledToolResult);
const ResultBatch = Schema.Struct({ events: ResultEvents });
const committed = Schema.decodeUnknownResult(Schema.fromJsonString(SandboxCheckpointResult.cases.Committed));
const acknowledged = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Struct({ data: ResultEvents })));
const PENDING: ReadonlySet<number> = new Set([HttpStatusCode.Accepted, HttpStatusCode.NoContent]);
type SessionIdentity = Pick<ManagedWorkerClaim, 'sessionId'>;
type ToolIdentity = { readonly toolId: ModelToolCallId };

export type ToolDurability = PublicationGuard & {
  readonly isToolDurabilityEnforced: boolean;
  readonly isReadOnly: (tool: ToolIdentity) => boolean;
  readonly markReadOnly: (tool: ToolIdentity) => void;
  readonly forgetReadOnly: (tool: ToolIdentity) => void;
  readonly isMountSaved: () => boolean;
  readonly markMountSaved: () => void;
};

type TransportInput = SessionIdentity & {
  readonly origin: string;
  readonly token: string;
  readonly transport: typeof fetch;
  readonly signal: AbortSignal;
  readonly durability: ToolDurability;
};

type CheckpointPoll = Pick<TransportInput, 'transport' | 'signal'> & {
  readonly checkpointUrl: URL;
  readonly headers: NonNullable<RequestInit['headers']>;
  readonly event: InstalledToolResult;
};

type DurabilityMode = { readonly lifetime: AbortController; readonly isToolDurabilityEnforced: boolean };

export function installedToolDurability({ isToolDurabilityEnforced, lifetime }: DurabilityMode): ToolDurability {
  const readOnly = new Set<ModelToolCallId>();
  const mount = { isSaved: false };

  return {
    ...publicationGuard({ lifetime }),
    isToolDurabilityEnforced,
    isReadOnly: ({ toolId }) => readOnly.has(toolId),
    markReadOnly: ({ toolId }) => {
      if (isToolDurabilityEnforced) {
        readOnly.add(toolId);
      }
    },
    forgetReadOnly: ({ toolId }) => {
      readOnly.delete(toolId);
    },
    isMountSaved: () => mount.isSaved,
    markMountSaved: () => {
      mount.isSaved = true;
    },
  };
}

function eventsPath({ sessionId }: SessionIdentity): string {
  return ['/v1/sessions', sessionId, 'events'].join('/');
}

async function pollCheckpoint({ transport, checkpointUrl, headers, signal, event }: CheckpointPoll): Promise<Response> {
  const initial = JSON.stringify({ event });
  const toolId = installedToolResultId({ event });
  const poll = JSON.stringify({ toolId });
  const intervalMs = Duration.toMillis(POLL_INTERVAL);

  for (let body = initial; ;) {
    const response = await transport(checkpointUrl, { method: HttpMethod.Post, headers, body, signal });

    if (!PENDING.has(response.status)) {
      return response;
    }

    const nextBody: string = (() => {
      if (response.status === HttpStatusCode.Accepted) {
        return poll;
      }

      return initial;
    })();

    body = nextBody;

    await cancelBody({ response });
    await delay(intervalMs, undefined, { signal });
  }
}

type ResponseInput = { readonly response: Response };

async function cancelBody({ response }: ResponseInput): Promise<void> {
  const body = Option.fromNullOr(response.body);

  if (Option.isSome(body)) {
    await body.value.cancel();
  }
}

type EventBatch = typeof ResultBatch.Type;

function matchesSubmission(sent: EventBatch['events'], received: EventBatch['events']): boolean {
  return (
    sent.length === received.length &&
    sent.every((event, index) => {
      const found = received[index];

      return (
        found !== undefined &&
        Result.isSuccess(Schema.decodeUnknownResult(EventStamp)(found)) &&
        found.type === event.type &&
        installedToolResultId({ event: found }) === installedToolResultId({ event })
      );
    })
  );
}

export function toolResultTransport({
  origin,
  sessionId,
  token,
  transport,
  signal,
  durability,
}: TransportInput): typeof fetch {
  const eventPath = eventsPath({ sessionId });
  const checkpointPath = installedComputerPath({ sessionId, resource: INSTALLED_TOOL_CHECKPOINT });
  const checkpointUrl = new URL(checkpointPath, origin);
  const headers = { [HttpHeader.Authorization]: `Bearer ${token}`, [HttpHeader.ContentType]: MediaType.Json };

  return async (input, init) => {
    const address: string = (() => {
      if (typeof input === 'object' && 'url' in input) {
        return input.url;
      }

      return String(input);
    })();

    const url = new URL(address);

    if (url.pathname !== eventPath || url.origin !== checkpointUrl.origin) {
      return await transport(input, init);
    }

    const request = new Request(input, init);

    if (request.method !== HttpMethod.Post) {
      return await transport(request);
    }

    async function send(): Promise<Response> {
      const payload: unknown = await request.clone().json();
      const { events } = await Schema.decodeUnknownPromise(ResultBatch)(payload);

      if (!durability.isToolDurabilityEnforced) {
        return await publishEvents({ transport, request, events });
      }

      return await checkpointAndPublish({ request, checkpointUrl, headers, signal, transport, durability, events });
    }

    return await durability.publish({ send });
  };
}

async function publishEvents({
  transport,
  request,
  events,
}: Pick<CheckpointDelivery, 'transport' | 'request' | 'events'>): Promise<Response> {
  const published = await transport(request);

  if (!published.ok) {
    return published;
  }

  // Keep the send inside the retry guard until the SDK can consume the entire response.
  const receipt = acknowledged(await published.text());

  if (
    published.status !== HttpStatusCode.Ok ||
    Result.isFailure(receipt) ||
    !matchesSubmission(events, receipt.success.data)
  ) {
    return new Response(null, { status: HttpStatusCode.BadGateway });
  }

  return Response.json(receipt.success, { status: published.status });
}

type CheckpointDelivery = EventBatch &
  Omit<CheckpointPoll, 'event'> &
  Pick<TransportInput, 'durability'> & { readonly request: Request };

async function checkpointAndPublish({
  request,
  checkpointUrl,
  headers,
  signal,
  transport,
  durability,
  events,
}: CheckpointDelivery): Promise<Response> {
  const successful = await Schema.decodeUnknownPromise(SuccessfulEvents)(
    events.filter((event) => event.is_error !== true),
  );
  const waitMs = Duration.toMillis(CHECKPOINT_WAIT);
  const deadline = AbortSignal.timeout(waitMs);
  const checkpointSignal = AbortSignal.any([signal, request.signal, deadline]);

  for (const event of successful) {
    const toolId = installedToolResultId({ event });

    if (!durability.isReadOnly({ toolId })) {
      const response = await pollCheckpoint({ transport, checkpointUrl, headers, signal: checkpointSignal, event });

      if (!response.ok) {
        return response;
      }

      const saved = committed(await response.text());

      if (response.status !== HttpStatusCode.Ok || Result.isFailure(saved)) {
        return new Response(null, { status: HttpStatusCode.BadGateway });
      }

      durability.markMountSaved();
    }
  }

  const published = await publishEvents({ transport, request, events });

  if (published.ok) {
    for (const event of successful) {
      const toolId = installedToolResultId({ event });

      durability.forgetReadOnly({ toolId });
    }
  }

  return published;
}
