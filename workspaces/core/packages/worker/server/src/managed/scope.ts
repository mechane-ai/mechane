import type { ManagedScope } from '@mechane/control-store';
import { managedWorkerAccess, RESUME_FAILED_INPUT } from '@mechane/managed-protocol';
import type { ManagedHttpRoute } from '@mechane/managed-protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { READ_METHODS } from '../http/methods.ts';
import { ManagedHttpError } from './http-error.ts';
import type { ManagedRequest } from './types.ts';
import { managedBody } from './wire.ts';
import { authenticateManagedResourceWorker } from './work-auth.ts';

const WorkerResults = Schema.Array(
  Schema.Struct({ type: Schema.Literals(['user.tool_result', 'user.custom_tool_result']) }),
);

type ManagedStore = ManagedRequest['store']['managed'];
type Admission = Pick<ManagedRequest, 'scope' | 'workerSession' | 'body'>;
type AdmissionStore = {
  readonly worker: Pick<ManagedStore['worker'], 'tokenScope'>;
  readonly installed: { readonly dispatch: Pick<ManagedStore['installed']['dispatch'], 'requireOrigin'> };
};

type ScopedInput = {
  readonly base: Pick<ManagedRequest, 'request' | 'query'> & { readonly store: { readonly managed: AdmissionStore } };
  readonly route: ManagedHttpRoute;
  readonly authenticate: () => Promise<ManagedScope>;
};

function applicationScope(scope: ManagedScope, operation: string) {
  if (operation === 'BetaCreateSession' || operation === 'BetaSendEvents') {
    return scope;
  }

  // A signed delivery can append events, but it cannot change the agent or its resources.
  const { origin: _origin, ...caller } = scope;

  return caller;
}

export async function scopedManagedRequest({ base, route, authenticate }: ScopedInput): Promise<Admission> {
  const { request, store, query } = base;
  const { operation, params } = route;
  const browser = new URL(request.url).pathname.startsWith('/console-api/');
  const isResumingFailedInput = query[RESUME_FAILED_INPUT] !== undefined;

  if (!browser) {
    const access = managedWorkerAccess({ operation });
    const worker = await authenticateManagedResourceWorker({ store, request, operation });

    if (worker !== null) {
      switch (access) {
        case 'session_read':
        case 'tool_result':
          if (params['session_id'] !== worker.sessionId) {
            throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Work credential cannot access this session');
          }

          break;
        case 'memory':
        case 'skill':
        case 'file':
          break;
        case 'work':
        case 'denied':
          throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Work credential cannot access this operation');
      }

      const body = await managedBody(route, request);

      if (access === 'tool_result' && (isResumingFailedInput || !Schema.is(WorkerResults)(body['events']))) {
        throw new ManagedHttpError(HttpStatusCode.Forbidden, 'A session worker may only submit tool results');
      }

      const { scope, ...workerSession } = worker;

      return { scope, workerSession, body };
    }
  }

  const scope = applicationScope(await authenticate(), operation);
  const sessionId = params['session_id'];
  const isCleanup = operation === 'BetaArchiveSession' || operation === 'BetaDeleteSession';

  if (sessionId !== undefined && !READ_METHODS.has(request.method) && !isCleanup) {
    await store.managed.installed.dispatch.requireOrigin({ scope, sessionId, isResumingFailedInput });
  }

  return { scope, body: await managedBody(route, request) };
}
