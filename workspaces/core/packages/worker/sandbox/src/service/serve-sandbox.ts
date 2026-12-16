import { HttpMethod, HttpStatusCode, SandboxOperationId } from '@mechane/records';
import {
  MANAGED_WORK_PATH,
  MANAGED_PROVIDER_SCOPE_HEADER,
  SandboxCheckpointIdentity,
  SandboxCompletionIdentity,
  SandboxCompletionReceipt,
  SandboxExecutionIdentity,
  SandboxExecutionObservation,
  SandboxExecutionResume,
  SandboxExecutionSubmission,
  SandboxRecoveryCheckpointRequest,
  SandboxRequest,
  SandboxRestoreRequest,
  SandboxStopIdentity,
} from '@mechane/sandbox-wire';
import type { SandboxExecutionResult, SandboxServiceIdentity } from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import type { SandboxObject } from '../sandbox-object.ts';
import { authenticate } from './authenticate.ts';
import { serveEvidence } from './evidence-route.ts';
import { serveInstalledComputer } from './installed-computer.ts';
import { serveInteractive } from './interactive-route.ts';
import { installedProviderScope } from './machine-settings.ts';
import { ManagedAllocationInactive } from './managed-machine-controller.ts';
import { accessExistingWorkspace, boundManagedSandbox, InstalledSession, readResponse } from './managed-sandbox.ts';
import type { SandboxServiceEnvironment } from './managed-sandbox.ts';
import { serveManagedWork } from './managed-work.ts';
import { InvalidSandboxRequestError, readBody } from './read-body.ts';
import { recoveryCheckpointResponse } from './recovery-checkpoint-response.ts';

type ServeInput = { readonly request: Request; readonly environment: SandboxServiceEnvironment };
type Stub = DurableObjectStub<SandboxObject>;
const INTERACTIVE_RESOURCES: ReadonlySet<string> = new Set(['processes', 'browser', 'runs']);
const isManagedAllocationInactive = Schema.is(Schema.toEncoded(ManagedAllocationInactive));

type ExecutionRoute = {
  readonly request: Request;
  readonly stub: Stub;
  readonly url: URL;
  readonly executionId: string;
  readonly action: string | undefined;
};

/** Authenticates the private compute route before binding its owner or dispatching an environment operation. */
export async function serveSandbox({ request, environment }: ServeInput): Promise<Response> {
  if (!(await authenticate({ request, environment }))) {
    return Response.json({ error: 'Unauthorized' }, { status: HttpStatusCode.Unauthorized });
  }

  try {
    return await routeSandbox({ request, environment });
  } catch (error) {
    if (isManagedAllocationInactive(error)) {
      return Response.json({ error: error._tag }, { status: HttpStatusCode.Conflict });
    }

    const isDecodingFailure = Schema.isSchemaError(error) || error instanceof SyntaxError || error instanceof URIError;

    if (isDecodingFailure || error instanceof InvalidSandboxRequestError) {
      return Response.json({ error: 'InvalidRequest' }, { status: HttpStatusCode.BadRequest });
    }

    throw error;
  }
}

async function routeSandbox({ request, environment }: ServeInput): Promise<Response> {
  const url = new URL(request.url);

  if (url.pathname === MANAGED_WORK_PATH) {
    return await serveManagedWork({ request, environment });
  }

  if (url.pathname.startsWith(`${MANAGED_WORK_PATH}/`)) {
    const [workspaceId, environmentId, sessionId, ...segments] = url.pathname
      .slice(MANAGED_WORK_PATH.length + 1)
      .split('/');

    const session = Schema.decodeUnknownSync(InstalledSession)({ workspaceId, environmentId, sessionId });
    const scope = request.headers.get(MANAGED_PROVIDER_SCOPE_HEADER);

    if (scope !== null && scope !== installedProviderScope({ environment })) {
      return new Response(null, { status: HttpStatusCode.Conflict });
    }

    const inspection = await accessExistingWorkspace({ request, environment, session, segments });

    if (inspection !== null) {
      return inspection;
    }

    const { stub, owner } = await boundManagedSandbox({ environment, session });
    const installed = await serveInstalledComputer({ request, session, stub, resource: segments.join('/') });

    if (installed !== null) {
      return installed;
    }

    return await routeResources({ request, url, identity: owner, stub, segments });
  }

  return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
}

type BoundResources = {
  readonly request: Request;
  readonly url: URL;
  readonly identity: SandboxServiceIdentity;
  readonly stub: Stub;
  readonly segments: ReadonlyArray<string>;
};

async function routeResources({ request, url, identity, stub, segments }: BoundResources): Promise<Response> {
  const [resource, executionId, action, ...remaining] = segments;

  if (remaining.length > 0) {
    return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
  }

  const isStopReceipt = resource === 'stop' && executionId !== undefined && action === undefined;

  if (isStopReceipt && request.method === HttpMethod.Get) {
    const stop = Schema.decodeUnknownSync(SandboxStopIdentity)({
      ...identity,
      operationId: decodeURIComponent(executionId),
    });

    return readResponse(await stub.readStop({ operationId: stop.operationId }));
  }

  if (resource !== undefined && INTERACTIVE_RESOURCES.has(resource)) {
    return await serveInteractive({ request, stub, url, resource, identity: executionId, action });
  }

  if (resource === 'evidence') {
    return await serveEvidence({ request, stub, url, owner: identity, artifactId: executionId, action });
  }

  const isCompletion = resource === 'completions' && executionId !== undefined;

  if (resource === 'completions' && executionId === undefined && request.method === HttpMethod.Get) {
    return Response.json({ receipts: await stub.retainedCompletions() });
  }

  if (resource === 'completions' && executionId === undefined && request.method === HttpMethod.Post) {
    const receipt = Schema.decodeUnknownSync(SandboxCompletionReceipt)(await readBody(request));
    const input = Schema.encodeSync(SandboxCompletionReceipt)(receipt);
    const accepted = await stub.acknowledgeCompletion({ input });

    if (!accepted) {
      return Response.json({ error: 'CompletionMismatch' }, { status: HttpStatusCode.Conflict });
    }

    return Response.json({ accepted: true });
  }

  if (isCompletion && action === undefined && request.method === HttpMethod.Get) {
    const completion = Schema.decodeUnknownSync(SandboxCompletionIdentity)({
      ...identity,
      executionId: decodeURIComponent(executionId),
    });

    return readResponse(await stub.completionReceipt({ executionId: completion.executionId }));
  }

  const isCheckpoint = resource === 'workspace' && executionId === 'checkpoints';
  const isRecoveryCheckpoint = resource === 'workspace' && executionId === 'recovery-checkpoints';

  const isRestore = resource === 'workspace' && executionId === 'restore' && action === undefined;

  if (isRestore && request.method === HttpMethod.Post) {
    const decoded = Schema.decodeUnknownSync(SandboxRestoreRequest)(await readBody(request));
    const encoded = Schema.encodeSync(SandboxRestoreRequest)(decoded);
    const result = await stub.restore({ request: encoded });

    return Response.json(result);
  }

  if (isRecoveryCheckpoint && action !== undefined && request.method === HttpMethod.Post) {
    const operationId = Schema.decodeUnknownSync(SandboxOperationId)(decodeURIComponent(action));
    const decoded = Schema.decodeUnknownSync(SandboxRecoveryCheckpointRequest)(await readBody(request));
    const encoded = Schema.encodeSync(SandboxRecoveryCheckpointRequest)(decoded);
    const result = await stub.retryCheckpoint({ operationId, request: encoded });

    return recoveryCheckpointResponse({ result });
  }

  if (isCheckpoint && action !== undefined && request.method === HttpMethod.Get) {
    const operationId = Schema.decodeUnknownSync(SandboxOperationId)(decodeURIComponent(action));
    return readResponse(await stub.readCheckpoint({ operationId }));
  }

  if (isCheckpoint && action !== undefined && request.method === HttpMethod.Post) {
    const checkpoint = Schema.decodeUnknownSync(SandboxCheckpointIdentity)({
      ...identity,
      operationId: decodeURIComponent(action),
    });

    const answer = await stub.checkpoint({ operationId: checkpoint.operationId });

    return Response.json(answer);
  }

  if (resource === 'executions' && executionId !== undefined) {
    const decoded = Schema.decodeUnknownSync(SandboxExecutionIdentity)({
      ...identity,
      executionId: decodeURIComponent(executionId),
    });

    return await executionRoute({ request, stub, url, executionId: decoded.executionId, action });
  }

  if (executionId !== undefined || action !== undefined) {
    return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
  }

  if (resource === 'stop' && request.method === HttpMethod.Post) {
    const receipt = await stub.stop();

    return Response.json(receipt, { status: HttpStatusCode.Accepted });
  }

  if (resource === 'workspace') {
    if (request.method === HttpMethod.Post) {
      const input = Schema.decodeUnknownSync(SandboxRequest)(await readBody(request));

      const report = await stub.manage({ request: Schema.encodeSync(SandboxRequest)(input) });

      return Response.json(report);
    }
  }

  return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
}

async function executionRoute({ request, stub, url, executionId, action }: ExecutionRoute): Promise<Response> {
  const identity = Schema.decodeUnknownSync(SandboxExecutionIdentity.fields.executionId)(executionId);

  if (action === 'cancel' && request.method === HttpMethod.Post) {
    await stub.cancelExecution({ executionId: identity });

    return new Response(null, { status: HttpStatusCode.NoContent });
  }

  if (action === 'cancel-pending' && request.method === HttpMethod.Post) {
    const answer = await stub.cancelPendingExecution({ executionId: identity });

    return executionResponse(answer);
  }

  if (action === 'resume' && request.method === HttpMethod.Post) {
    const input = Schema.decodeUnknownSync(SandboxExecutionResume)(await readBody(request));
    const encoded = Schema.encodeSync(SandboxExecutionResume)(input);
    const answer = await stub.resumeExecution({ ...encoded, executionId: identity });

    return executionResponse(answer);
  }

  if (action !== undefined) {
    return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
  }

  if (request.method === HttpMethod.Get) {
    const query = Schema.decodeUnknownSync(SandboxExecutionObservation)({
      waitMs: url.searchParams.get('waitMs') ?? '0',
    });

    const answer = await stub.observeExecution({ executionId: identity, waitMs: query.waitMs });

    return executionResponse(answer);
  }

  if (request.method === HttpMethod.Post) {
    const input = Schema.decodeUnknownSync(SandboxExecutionSubmission)(await readBody(request));
    const encoded = Schema.encodeSync(SandboxExecutionSubmission)(input);
    const answer = await stub.runExecution({ ...encoded, executionId: identity });

    return executionResponse(answer);
  }

  return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
}

function executionResponse(answer: typeof SandboxExecutionResult.Encoded): Response {
  if (answer._tag === 'ExecutionNotFound') {
    return Response.json(answer, { status: HttpStatusCode.NotFound });
  }

  if (answer._tag === 'ExecutionReused') {
    return Response.json(answer, { status: HttpStatusCode.Conflict });
  }

  return Response.json(answer);
}
