import type { ControlStore, ManagedScope } from '@mechane/control-store';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import type { SandboxOperationId } from '@mechane/records';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import {
  INSTALLED_TOOL_CHECKPOINT,
  MANAGED_PROVIDER_SCOPE_HEADER,
  installedComputerAccess,
  installedComputerQuery,
  installedComputerServicePath,
} from '@mechane/sandbox-wire';
import { Option, Redacted } from 'effect';
import { readTextBody } from '../http/body.ts';
import { ManagedHttpError } from './http-error.ts';
import { linkInstalledCapture } from './installed-capture-link.ts';
import { authorizeWorkerComputer } from './installed-computer-access.ts';
import { readInstalledInspection } from './installed-inspection.ts';
import { startInstalledProcess } from './installed-process-start.ts';
import { submitInstalledToolCheckpoint } from './installed-tool-checkpoint.ts';
import { isComputerOwner, submitCheckpointRepair } from './submit-checkpoint-repair.ts';
import { workerBearer } from './work-auth.ts';

const ComputerPath = /^\/internal\/managed\/sessions\/(sesn_[A-Za-z0-9_-]{1,128})\/computer\/(.+)$/u;
const REQUEST_TIMEOUT_MS = 30_000;
const REPAIR_PREFIX = 'workspace/recovery-checkpoints/';

export function repairResource(operationId: SandboxOperationId): string {
  return REPAIR_PREFIX + encodeURIComponent(operationId);
}

const PRIVATE_HEADERS = {
  [HttpHeader.CacheControl]: 'private, no-store',
  [HttpHeader.XContentTypeOptions]: 'nosniff',
} as const;

const READ_HEADERS: ReadonlyArray<HttpHeader> = [
  HttpHeader.ContentType,
  HttpHeader.ContentLength,
  HttpHeader.ContentRange,
  HttpHeader.AcceptRanges,
  HttpHeader.ContentDisposition,
];

type Endpoint = { readonly sessionId: string; readonly resource: string };

type RequestScope = {
  readonly store: ControlStore;
  readonly request: Request;
  readonly authenticate: () => Promise<ManagedScope>;
  readonly readProviderScope: () => Promise<string>;
  readonly configuration: RuntimeConfiguration;
};

export function matchInstalledComputer(path: string): Endpoint | null {
  const [, sessionId, resource] = ComputerPath.exec(path) ?? [];

  if (sessionId === undefined || resource === undefined) {
    return null;
  }

  return { sessionId, resource };
}

type ComputerService = { readonly sandbox: Pick<RuntimeConfiguration['sandbox'], 'bearer'> };

export function privateComputerHeaders(configuration: ComputerService): Headers {
  return new Headers({ [HttpHeader.Authorization]: `Bearer ${Redacted.value(configuration.sandbox.bearer)}` });
}

export async function sessionComputer(store: ControlStore, scope: ManagedScope, sessionId: string) {
  const { agentId, environmentId, isInstalled } = await store.managed.sessions.runtimeBinding({ scope, id: sessionId });

  return { workspaceId: scope.workspaceId, agentId, environmentId, isInstalled, sessionId };
}

async function resolveComputer(input: RequestScope & Endpoint) {
  const { store, request, sessionId, authenticate, resource, configuration } = input;
  const headers = privateComputerHeaders(configuration);
  const classification = installedComputerAccess({ method: request.method, resource });

  if (Option.isNone(classification)) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'Computer operation not found');
  }

  const access = classification.value;

  const token = workerBearer(request);

  if (token.startsWith('sk-ant-req-')) {
    if (access === 'repair') {
      throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Computer repair requires a workspace owner');
    }

    const { grant, verifyDispatch } = await authorizeWorkerComputer({
      store,
      request,
      sessionId,
      token,
      resource,
      access,
    });

    headers.set(HttpHeader.MechaneAllocationGeneration, String(grant.generation));
    headers.set(HttpHeader.MechaneWorkId, grant.workId);

    return { computer: grant, headers, verifyDispatch };
  }

  const scope = await authenticate();

  if (access === 'tool') {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'This operation requires the session worker');
  }

  const session = await sessionComputer(store, scope, sessionId);

  if (!session.isInstalled) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'This session has no installed computer');
  }

  if (access !== 'repair') {
    return { computer: session, headers };
  }

  if (!(await isComputerOwner(store.auth, scope))) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Computer repair requires a workspace owner');
  }

  return { computer: session, headers, owner: { scope, authenticate } };
}

export async function handleInstalledComputer(input: RequestScope & Endpoint): Promise<Response> {
  const resolved = await resolveComputer(input);
  const response = await proxyInstalledComputer(input, resolved);
  const { computer } = resolved;

  if (!('workId' in computer)) {
    return response;
  }

  return await linkInstalledCapture({
    computer,
    resource: input.resource,
    response,
    publicOrigin: input.configuration.publicOrigin,
  });
}

type BoundComputer = Awaited<ReturnType<typeof resolveComputer>>;

type ProxyRequest = Omit<RequestScope, 'authenticate'> & Endpoint;

export async function proxyInstalledComputer(input: ProxyRequest, bound: BoundComputer): Promise<Response> {
  const { request, resource, configuration } = input;
  const { computer, verifyDispatch } = bound;
  const headers = new Headers(bound.headers);
  const path = installedComputerServicePath({ ...computer, resource });
  const destination = new URL(path, configuration.sandbox.origin);
  const query = new URL(request.url).searchParams;

  const normalized = installedComputerQuery({ resource, query });

  if (Option.isNone(normalized)) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Invalid computer receipt cursor');
  }

  destination.search = normalized.value;

  if (resource === 'allocation') {
    const allocation = await input.store.managed.worker.allocations.status(computer);

    return Response.json({ allocation }, { headers: PRIVATE_HEADERS });
  }

  const range = request.headers.get(HttpHeader.Range);

  if (range !== null && resource.startsWith('evidence/') && resource.endsWith('/content')) {
    headers.set(HttpHeader.Range, range);
  }

  const options: RequestInit = {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  };

  async function submit(body: string, scope?: string): Promise<Response> {
    headers.set(HttpHeader.ContentType, MediaType.Json);

    if (scope !== undefined) {
      headers.set(MANAGED_PROVIDER_SCOPE_HEADER, scope);
    }

    await verifyDispatch?.();

    return await fetch(destination, { ...options, body });
  }

  if (request.method !== HttpMethod.Post) {
    return await computerReply(await fetch(destination, options), resource);
  }

  return await computerReply(await forwardComputerPost(input, bound, submit), resource);
}

async function forwardComputerPost(
  input: ProxyRequest,
  { computer, headers: grantedHeaders, owner }: BoundComputer,
  submit: (body: string, scope?: string) => Promise<Response>,
): Promise<Response> {
  const { request, resource, configuration } = input;

  if (request.headers.get(HttpHeader.ContentType)?.split(';')[0]?.trim() !== MediaType.Json) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Expected application/json');
  }

  if (/^processes\/[^/]+$/u.test(resource)) {
    return await startInstalledProcess({ ...input, submit });
  }

  if (resource.startsWith(REPAIR_PREFIX)) {
    if (owner === undefined) {
      throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Computer repair requires a workspace owner');
    }

    if (!hasInstalledWorkspaceService(configuration.sandbox)) {
      throw new ManagedHttpError(HttpStatusCode.Conflict, 'The installed computer provider has changed');
    }

    return await submitCheckpointRepair({
      request,
      computer,
      owner,
      submit,
      readProviderScope: input.readProviderScope,
      access: input.store.auth,
      sessions: input.store.managed.sessions,
      allocations: input.store.managed.worker.allocations,
      readWorkspace: () => readInstalledInspection({ configuration, computer, request, headers: grantedHeaders }),
    });
  }

  if (resource === INSTALLED_TOOL_CHECKPOINT && 'workId' in computer) {
    const { worker } = input.store.managed;

    return await submitInstalledToolCheckpoint({ request, submit, worker, grant: computer });
  }

  return await submit(await readTextBody(request));
}

async function computerReply(reply: Response, resource: string): Promise<Response> {
  if (reply.status === HttpStatusCode.Unauthorized || reply.status >= HttpStatusCode.InternalServerError) {
    await reply.body?.cancel();

    throw new ManagedHttpError(HttpStatusCode.Unavailable, 'The session computer is unavailable');
  }

  const isRepairRefusal = resource.startsWith(REPAIR_PREFIX) && reply.status === HttpStatusCode.Conflict;

  if (!reply.ok && !isRepairRefusal && reply.status !== HttpStatusCode.RangeNotSatisfiable) {
    await reply.body?.cancel();

    if (reply.status < HttpStatusCode.BadRequest) {
      throw new ManagedHttpError(HttpStatusCode.BadGateway, 'The session computer returned an unexpected redirect');
    }

    if (reply.status === HttpStatusCode.Conflict) {
      throw new ManagedHttpError(reply.status, 'The allocation or original operation has changed');
    }

    if (reply.status === HttpStatusCode.NotFound) {
      throw new ManagedHttpError(reply.status, 'Computer receipt not found');
    }

    throw new ManagedHttpError(reply.status, 'The computer rejected the request');
  }

  const visible = new Headers(PRIVATE_HEADERS);

  for (const key of READ_HEADERS) {
    const value = reply.headers.get(key);

    if (value !== null) {
      visible.set(key, value);
    }
  }

  return new Response(reply.body, { status: reply.status, headers: visible });
}
