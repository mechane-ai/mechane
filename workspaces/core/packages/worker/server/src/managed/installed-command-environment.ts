import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import {
  ExecutionEnvironment,
  INSTALLED_RESTRICTED_COMMAND_HEADER,
  INSTALLED_WAKE_TOOL_HEADER,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';
import { getSessionRuntime } from './session-runtime.ts';
import type { ManagedRequest } from './types.ts';
import { authenticateManagedResourceWorker, requireWorkerWorkspace, workerBearer } from './work-auth.ts';

type EnvironmentRequest = Pick<ManagedRequest, 'store' | 'sessions' | 'configuration' | 'wakeInstalledSession'> & {
  readonly request: Request;
  readonly sessionId: string;
};

async function claimWake(input: EnvironmentRequest, toolUseId: string) {
  const { request, store, sessionId } = input;

  const worker = await authenticateManagedResourceWorker({ store, request, isToolResult: false });

  if (worker === null || !worker.isInstalled || worker.sessionId !== sessionId) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Only the installed session worker can claim this command');
  }

  const runtime = await getSessionRuntime({ ...input, scope: worker.scope }, sessionId);

  return await runtime.claimWakeCommand({ sessionId, leaseId: worker.leaseId, toolUseId });
}

export async function installedCommandEnvironment(input: EnvironmentRequest): Promise<Response> {
  const { request, sessionId, store } = input;

  if (request.method !== HttpMethod.Get) {
    throw new ManagedHttpError(HttpStatusCode.MethodNotAllowed, 'Use GET for the command environment');
  }

  const token = workerBearer(request);

  if (!token.startsWith('sk-ant-req-')) {
    throw new ManagedHttpError(HttpStatusCode.Unauthorized, 'An installed work credential is required');
  }

  const toolUseId = request.headers.get(INSTALLED_WAKE_TOOL_HEADER);
  const supportsRestrictedCommand = request.headers.get(INSTALLED_RESTRICTED_COMMAND_HEADER) === '1';
  const { workspaceId, environment } = await store.managed.installed.commandAccess.resolve({
    sessionId,
    token,
    supportsRestrictedCommand,
    wakeCommand: toolUseId === null ? undefined : await claimWake(input, toolUseId),
  });

  requireWorkerWorkspace(request, workspaceId);

  const payload = Schema.encodeSync(ExecutionEnvironment)(environment);

  return Response.json(payload, { headers: { [HttpHeader.CacheControl]: 'no-store' } });
}
