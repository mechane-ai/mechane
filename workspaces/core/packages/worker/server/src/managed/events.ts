import { RESUME_FAILED_INPUT } from '@mechane/managed-protocol';
import { HttpHeader, HttpStatusCode } from '@mechane/records';
import {
  ManagedEventPageInput,
  ManagedSessionSend,
  ManagedStreamRequest,
  ManagedThreadPageInput,
} from '@mechane/runtime';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import { Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';
import { sendInstalledToolResults } from './installed-tool-receipts.ts';
import { managedPageQuery } from './page-query.ts';
import { requiredPathParams } from './request-input.ts';
import { getSessionRuntime } from './session-runtime.ts';
import type { ManagedRequest } from './types.ts';

type ActorPage = { readonly data: ReadonlyArray<unknown>; readonly has_more: boolean; readonly last_id: string | null };

function publicPage(page: ActorPage) {
  if (page.has_more) {
    return { data: page.data, next_page: page.last_id };
  }

  return { data: page.data, next_page: null };
}

function eventInput<T>(schema: Schema.Codec<T, unknown>, value: unknown, message: string): T {
  try {
    return Schema.decodeUnknownSync(schema)(value);
  } catch {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, message);
  }
}

function lastEventIdHeader(request: Request): string | undefined {
  const value = request.headers.get(HttpHeader.LastEventId)?.trim();

  if (value === undefined || value.length === 0) {
    return undefined;
  }

  return value;
}

type SendEventsInput = {
  readonly input: ManagedRequest;
  readonly batch: ManagedSessionSend;
  readonly runtime: Pick<Awaited<ReturnType<typeof getSessionRuntime>>, 'send' | 'resumeFailedInput'>;
};

async function sendEvents({
  input: { workerSession, scope, configuration, store, query },
  batch,
  runtime: { send, resumeFailedInput },
}: SendEventsInput) {
  const failedInputId = query[RESUME_FAILED_INPUT];

  if (failedInputId !== undefined) {
    const { sessionId, events } = batch;

    if (typeof failedInputId !== 'string' || events.length !== 1 || events[0]?.['type'] !== 'user.message') {
      throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Resuming a failed input requires one user.message');
    }

    return await resumeFailedInput({ sessionId, failedInputId, events });
  }

  if (workerSession === undefined) {
    return await send({ ...batch, senderId: scope.principalId });
  }

  if (!workerSession.isInstalled) {
    return await send(batch);
  }

  const allocation = await store.managed.installed.allocationLease(workerSession);

  if (
    allocation?.state !== 'active' ||
    allocation.provider !== configuration.sandbox.provider ||
    allocation.leaseId !== workerSession.leaseId ||
    allocation.workId !== workerSession.workId
  ) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'The result is not from the active installed worker');
  }

  if (!hasInstalledWorkspaceService(allocation)) {
    return await send(batch);
  }

  const { generation, providerScope } = allocation;

  return await sendInstalledToolResults({ ...workerSession, generation, providerScope, configuration, send, batch });
}

export async function handleEvents(input: ManagedRequest): Promise<unknown> {
  const { operation, params, query } = input;
  const pathParam = requiredPathParams({
    params,
    missing: (key) => new ManagedHttpError(HttpStatusCode.BadRequest, `Missing ${key}`),
  });
  const sessionId = pathParam('session_id');
  const runtime = await getSessionRuntime(input, sessionId);
  const { page: afterId, maxRows: limit, ...filters } = managedPageQuery(query);
  const workerLeaseId = input.workerSession?.leaseId;

  switch (operation) {
    case 'BetaSendEvents': {
      const batch = eventInput(
        ManagedSessionSend,
        { sessionId, workerLeaseId, events: input.body['events'] },
        'Invalid event batch',
      );

      return { data: await sendEvents({ input, batch, runtime }) };
    }
    case 'BetaListEvents':
    case 'BetaListSessionThreadEvents': {
      const target = {
        sessionId,
        workerLeaseId,
        threadId: params['thread_id'],
        afterId,
        limit,
        ...filters,
        order: query['order'],
        types: query['types[]'],
      };

      const list = eventInput(ManagedEventPageInput, target, 'Invalid event list parameters');
      const page = await runtime.events(list);

      return publicPage(page);
    }
    case 'BetaStreamSessionEvents':
    case 'BetaStreamSessionThreadEvents': {
      if (workerLeaseId !== undefined && query['event_deltas[]'] !== undefined) {
        throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Worker credentials cannot stream model previews');
      }

      const target = {
        sessionId,
        workerLeaseId,
        threadId: params['thread_id'],
        lastEventId: lastEventIdHeader(input.request),
        eventDeltas: query['event_deltas[]'],
      };

      const stream = eventInput(ManagedStreamRequest, target, 'Invalid event stream parameters');

      return await runtime.stream({ ...stream, signal: input.request.signal });
    }
    case 'BetaListSessionThreads': {
      const target = { sessionId, afterId, limit, ...filters, statuses: query['statuses[]'] };
      const list = eventInput(ManagedThreadPageInput, target, 'Invalid thread list parameters');
      const page = await runtime.threads(list);

      return publicPage(page);
    }
    case 'BetaGetSessionThread':
      return await runtime.thread({ sessionId, threadId: pathParam('thread_id') });
    case 'BetaArchiveSessionThread':
      return await runtime.archiveThread({ sessionId, threadId: pathParam('thread_id') });
    default:
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Unknown event or thread operation');
  }
}
