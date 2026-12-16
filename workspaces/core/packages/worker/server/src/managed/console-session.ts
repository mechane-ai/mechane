import type { ControlStore, ManagedScope } from '@mechane/control-store';
import { ConsoleSessionEvidencePage } from '@mechane/protocol';
import type { ConsoleSessionRoute } from '@mechane/protocol';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import type { RuntimeConfiguration } from '@mechane/runtime';
import { SandboxEvidenceMetadata } from '@mechane/sandbox-provider';
import { Schema } from 'effect';
import { resolveSandboxBackend } from '../sandboxes/provider-dispatch.ts';
import { readConsoleComputer } from './console-computer.ts';
import { ManagedHttpError } from './http-error.ts';
import { privateComputerHeaders, proxyInstalledComputer, sessionComputer } from './installed-computer.ts';

const DIRECT_EVIDENCE_LIST_MAX_ROWS = 100;

const PRIVATE_HEADERS = {
  [HttpHeader.CacheControl]: 'private, no-store',
  [HttpHeader.XContentTypeOptions]: 'nosniff',
} as const;

type Read = {
  readonly route: ConsoleSessionRoute;
  readonly request: Request;
  readonly configuration: RuntimeConfiguration;
  readonly store: ControlStore;
  readonly workspaceFiles: R2Bucket | undefined;
  readonly authenticate: (request: Request) => Promise<ManagedScope>;
};

async function tryReadDirectEvidence({
  route,
  request,
  store,
  workspaceFiles,
}: Pick<Read, 'route' | 'request' | 'store' | 'workspaceFiles'>): Promise<Response | null> {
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

async function listDirectEvidence({ store, route }: Pick<Read, 'store' | 'route'>): Promise<Response | null> {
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

async function authorizeConsoleSession({ route, request, store, authenticate }: Read) {
  const isHead = request.method === HttpMethod.Head;

  if (request.method !== HttpMethod.Get && !(isHead && route.hasContent)) {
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

  const read = new Request(request.url, { method: request.method, headers: selection, signal: request.signal });
  const scope = await authenticate(read);
  const computer = await sessionComputer(store, scope, route.sessionId);

  if (computer.workspaceId !== route.workspaceId || computer.agentId !== route.agentId) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'Session not found');
  }

  return { read, computer };
}

function installedCapacity(configuration: RuntimeConfiguration): number {
  return resolveSandboxBackend(configuration).kind === 'none' ? 0 : configuration.maxMachines;
}

export async function readConsoleSession(input: Read): Promise<Response> {
  const { route, configuration, store, workspaceFiles } = input;
  const { read, computer } = await authorizeConsoleSession(input);
  const hasCloudflareProxy = computer.isInstalled && configuration.sandbox.provider === 'cloudflare';

  async function readResource(resource: string) {
    const headers = privateComputerHeaders(configuration);
    const target = { configuration, store, request: read, resource, sessionId: route.sessionId };

    return await proxyInstalledComputer(target, { computer, headers });
  }

  if (route.resource === 'computer') {
    const summary = await readConsoleComputer({
      isInstalled: computer.isInstalled,
      readQueue: () =>
        store.managed.installed.queueStatus({ ...computer, maximumMachines: installedCapacity(configuration) }),
      readAllocation: () => store.managed.worker.allocations.status(computer),
      readWorkspace: async () => {
        if (!hasCloudflareProxy) {
          return null;
        }

        return await readResource('workspace');
      },
    });

    return Response.json(summary, { headers: PRIVATE_HEADERS });
  }

  const direct = await tryReadDirectEvidence({ route, request: read, store, workspaceFiles });

  if (direct !== null) {
    return direct;
  }

  if (!hasCloudflareProxy) {
    if (route.resource !== 'evidence') {
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'This session has no installed evidence');
    }

    const page = Schema.encodeSync(ConsoleSessionEvidencePage)({ artifacts: [], hasMore: false });

    return Response.json(page, { headers: PRIVATE_HEADERS });
  }

  return await readResource(route.resource);
}
