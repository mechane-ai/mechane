import type { ControlStore, ManagedScope } from '@mechane/control-store';
import { ConsoleSessionEvidencePage } from '@mechane/protocol';
import type { ConsoleSessionRoute } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { hasInstalledWorkspaceService, SandboxEvidenceMetadata } from '@mechane/sandbox-provider';
import { Schema } from 'effect';
import { resolveSandboxBackend } from '../sandboxes/provider-dispatch.ts';
import { readConsoleComputer } from './console-computer.ts';
import { readConsoleRepairReceipt } from './console-repair.ts';
import { ManagedHttpError } from './http-error.ts';
import { readInstalledCallDiagnostics } from './installed-call-diagnostics.ts';
import {
  privateComputerHeaders,
  proxyInstalledComputer,
  repairResource,
  sessionComputer,
} from './installed-computer.ts';
import { readInstalledInspection } from './installed-inspection.ts';
import { isComputerOwner } from './submit-checkpoint-repair.ts';
import type { ManagedRequest } from './types.ts';

const DIRECT_EVIDENCE_LIST_MAX_ROWS = 100;

const PRIVATE_HEADERS = {
  [HttpHeader.CacheControl]: 'private, no-store',
  [HttpHeader.XContentTypeOptions]: 'nosniff',
} as const;

type SessionRequest = {
  readonly route: ConsoleSessionRoute;
  readonly request: Request;
  readonly configuration: RuntimeConfiguration;
  readonly store: ControlStore;
  readonly sessions: ManagedRequest['sessions'];
  readonly workspaceFiles: R2Bucket | undefined;
  readonly authenticate: (request: Request) => Promise<ManagedScope>;
  readonly readProviderScope: () => Promise<string>;
};

async function tryReadDirectEvidence({
  route,
  request,
  store,
  workspaceFiles,
}: Pick<SessionRequest, 'route' | 'request' | 'store' | 'workspaceFiles'>): Promise<Response | null> {
  if (route.artifactId !== undefined) {
    const stored = await store.managed.evidence.get({
      workspaceId: route.workspaceId,
      sessionId: route.sessionId,
      artifactId: route.artifactId,
    });

    if (stored === null) {
      return null;
    }

    if (!route.hasContent) {
      const payload = Schema.encodeSync(SandboxEvidenceMetadata)(stored);

      return Response.json(payload, { headers: PRIVATE_HEADERS });
    }

    if (workspaceFiles === undefined) {
      throw new ManagedHttpError(HttpStatusCode.Unavailable, 'Workspace object storage is not configured');
    }

    const object = await workspaceFiles.get(stored.r2Key);

    if (object === null) {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Evidence content is missing');
    }

    const headers = new Headers({
      ...PRIVATE_HEADERS,
      [HttpHeader.ContentType]: stored.mediaType,
      [HttpHeader.ContentLength]: String(stored.sizeBytes),
    });

    if (request.method === HttpMethod.Head) {
      return new Response(null, { status: HttpStatusCode.Ok, headers });
    }

    return new Response(object.body, { status: HttpStatusCode.Ok, headers });
  }

  return await listDirectEvidence({ store, route });
}

async function listDirectEvidence({ store, route }: Pick<SessionRequest, 'store' | 'route'>): Promise<Response | null> {
  const rows = await store.managed.evidence.list({
    workspaceId: route.workspaceId,
    sessionId: route.sessionId,
    maxRows: DIRECT_EVIDENCE_LIST_MAX_ROWS,
  });

  if (rows.length === 0) {
    return null;
  }

  const artifacts = rows.map((row) => Schema.encodeSync(SandboxEvidenceMetadata)(row));

  return Response.json({ artifacts, hasMore: false }, { headers: PRIVATE_HEADERS });
}

async function authorizeConsoleSession({ route, request, store, authenticate }: SessionRequest) {
  const isHead = request.method === HttpMethod.Head;
  const isRepair = request.method === HttpMethod.Post && route.operationId !== undefined;

  if (request.method !== HttpMethod.Get && !(isHead && route.hasContent) && !isRepair) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'Session operation not found');
  }

  if (request.headers.has(HttpHeader.Authorization) || request.headers.has(HttpHeader.ApiKey)) {
    throw new ManagedHttpError(HttpStatusCode.Unauthorized, 'Use the Console browser session');
  }

  const selected = request.headers.get(HttpHeader.AnthropicWorkspaceId);

  if (selected !== null && selected !== route.workspaceId) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Workspace is not accessible');
  }

  const selection = new Headers(request.headers);

  selection.set(HttpHeader.AnthropicWorkspaceId, route.workspaceId);

  const selectedRequest = new Request(request.url, {
    method: request.method,
    headers: selection,
    signal: request.signal,
  });
  const scope = await authenticate(selectedRequest);
  const computer = await sessionComputer(store, scope, route.sessionId);

  if (computer.workspaceId !== route.workspaceId || computer.agentId !== route.agentId) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'Session not found');
  }

  return { scope, computer, authenticate: () => authenticate(selectedRequest) };
}

function installedCapacity(configuration: RuntimeConfiguration): number {
  return resolveSandboxBackend(configuration).kind === 'none' ? 0 : configuration.maxMachines;
}

type Admission = Awaited<ReturnType<typeof authorizeConsoleSession>>;

async function processComputer(input: SessionRequest, { scope, computer, authenticate }: Admission) {
  const { route, request, configuration, store, sessions } = input;
  const isOwner = await isComputerOwner(store.auth, scope);
  const headers = privateComputerHeaders(configuration);

  if (route.operationId !== undefined) {
    if (!isOwner) {
      throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Computer repair requires a workspace owner');
    }

    if (!computer.isInstalled || !hasInstalledWorkspaceService(configuration.sandbox)) {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'This session has no installed computer');
    }

    const allocation = await store.managed.worker.allocations.status(computer);

    if (allocation === null || !hasInstalledWorkspaceService(allocation)) {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Computer receipt not found');
    }

    const target = {
      configuration,
      store,
      sessionId: route.sessionId,
      request,
      resource: repairResource(route.operationId),
      readProviderScope: input.readProviderScope,
    };
    const reply = await proxyInstalledComputer(target, { computer, headers, owner: { scope, authenticate } });
    const receipt = await readConsoleRepairReceipt(route.operationId, reply);

    return Response.json(receipt, { status: reply.status, headers: PRIVATE_HEADERS });
  }

  const summary = await readConsoleComputer({
    readAllocation: () => store.managed.installed.allocationLease(computer),
    readWorkspace: () => readInstalledInspection({ configuration, computer, request, headers }),
    isInstalled: computer.isInstalled,
    readQueue: () =>
      store.managed.installed.queueStatus({ ...computer, maximumMachines: installedCapacity(configuration) }),
    readOwnerCalls: isOwner
      ? (leaseId, saved) => readInstalledCallDiagnostics({ sessions, session: computer, leaseId, saved })
      : null,
  });

  return Response.json(summary, { headers: PRIVATE_HEADERS });
}

export async function handleConsoleSession(input: SessionRequest): Promise<Response> {
  const { route, configuration } = input;
  const admission = await authorizeConsoleSession(input);

  if (route.resource === 'computer' || route.operationId !== undefined) {
    return await processComputer(input, admission);
  }

  const { computer } = admission;
  const direct = await tryReadDirectEvidence(input);

  if (direct !== null) {
    return direct;
  }

  if (!computer.isInstalled || !hasInstalledWorkspaceService(configuration.sandbox)) {
    if (route.resource !== 'evidence') {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'This session has no installed evidence');
    }

    const page = Schema.encodeSync(ConsoleSessionEvidencePage)({ artifacts: [], hasMore: false });

    return Response.json(page, { headers: PRIVATE_HEADERS });
  }

  const target = { ...input, resource: route.resource, sessionId: route.sessionId };

  return await proxyInstalledComputer(target, { computer, headers: privateComputerHeaders(configuration) });
}
