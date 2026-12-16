import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import { hasInstalledWorkspaceService } from '@mechane/sandbox-provider';
import {
  MANAGED_PROVIDER_SCOPE_HEADER,
  MANAGED_RELEASE_GENERATION_HEADER,
  MANAGED_WORK_DURABILITY_HEADER,
  MANAGED_WORK_DURABILITY_VERSION,
  MANAGED_WORK_PATH,
  ManagedProviderScope,
  ManagedReleaseOutcome,
  ManagedRuntimeSpec,
  ManagedSandboxWorkAction,
  ManagedWorkerClaim,
} from '@mechane/sandbox-wire';
import type { ManagedWorkerSession } from '@mechane/sandbox-wire';
import { waitFor } from '@mechane/utilities';
import { DateTime, Duration, Redacted, Schema } from 'effect';
import type { RuntimeConfiguration } from '../config.ts';

type Connection = Pick<RuntimeConfiguration, 'sandbox'>;
type Session = typeof ManagedWorkerSession.Type & { readonly workspaceId: string };
type Allocation = Session & { readonly generation: number; readonly providerScope: string };
type LeaseAction = typeof ManagedSandboxWorkAction.Touch | typeof ManagedSandboxWorkAction.Release;

type StartCommand = Allocation &
  ManagedWorkerClaim & {
    readonly runtime?: ManagedRuntimeSpec;
    readonly action: typeof ManagedSandboxWorkAction.Start;
  };

type Command =
  | Session
  | (Allocation & { readonly action: LeaseAction; readonly isLaunchBound?: boolean })
  | StartCommand;

type RequestInput = Connection & { readonly method: HttpMethod; readonly command: Command };

export class ManagedSandboxResponseError extends Error {
  readonly status: number;
  readonly action: 'start' | 'touch' | 'release' | 'delete' | 'inspect';

  constructor(status: number, action: ManagedSandboxResponseError['action']) {
    super(`Managed sandbox request returned HTTP ${status}`);

    this.name = 'ManagedSandboxResponseError';
    this.status = status;
    this.action = action;
  }
}

function encodeCommand({ command }: Pick<RequestInput, 'command'>): string {
  const { workspaceId, environmentId, sessionId } = command;
  const session = { workspaceId, environmentId, sessionId };

  if (!('action' in command)) {
    return JSON.stringify(session);
  }

  const { action, generation } = command;

  if (action === ManagedSandboxWorkAction.Start) {
    const claim = Schema.encodeSync(ManagedWorkerClaim)(command);
    const payload: Record<string, unknown> = { workspaceId, generation, ...claim, action };

    if (command.runtime !== undefined) {
      payload['runtime'] = Schema.encodeSync(ManagedRuntimeSpec)(command.runtime);
    }

    return JSON.stringify(payload);
  }

  return JSON.stringify({ ...session, generation, action });
}

const REQUEST_TIMEOUT_MS = 60_000;

export async function readManagedProviderScope({ sandbox }: Connection): Promise<string> {
  const url = new URL(MANAGED_WORK_PATH, sandbox.origin);
  const bearer = Redacted.value(sandbox.bearer);
  const response = await fetch(url, {
    headers: { [HttpHeader.Authorization]: `Bearer ${bearer}` },
    method: HttpMethod.Head,
    redirect: 'manual',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (response.status !== HttpStatusCode.NoContent) {
    throw new ManagedSandboxResponseError(response.status, 'inspect');
  }

  return Schema.decodeUnknownSync(ManagedProviderScope)(response.headers.get(MANAGED_PROVIDER_SCOPE_HEADER));
}

async function requestManagedWorkspace({ sandbox, method, command }: RequestInput): Promise<number> {
  const url = new URL(MANAGED_WORK_PATH, sandbox.origin);
  const bearer = Redacted.value(sandbox.bearer);

  const headers = new Headers({
    [HttpHeader.Authorization]: `Bearer ${bearer}`,
    [HttpHeader.ContentType]: MediaType.Json,
  });

  if ('action' in command && command.action === ManagedSandboxWorkAction.Start) {
    headers.set(MANAGED_WORK_DURABILITY_HEADER, MANAGED_WORK_DURABILITY_VERSION);
  }

  if ('action' in command) {
    headers.set(MANAGED_PROVIDER_SCOPE_HEADER, command.providerScope);
  }

  if ('isLaunchBound' in command && command.isLaunchBound) {
    headers.set(MANAGED_RELEASE_GENERATION_HEADER, String(command.generation));
  }

  const body = encodeCommand({ command });
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  const response = await fetch(url, { method, redirect: 'manual', headers, body, signal });

  await response.body?.cancel();

  if ('action' in command && command.action === ManagedSandboxWorkAction.Release) {
    const scope = response.headers.get(MANAGED_PROVIDER_SCOPE_HEADER);
    const generation = response.headers.get(MANAGED_RELEASE_GENERATION_HEADER);

    if (response.status >= HttpStatusCode.InternalServerError) {
      return response.status;
    }

    if (scope !== command.providerScope || generation !== String(command.generation)) {
      return HttpStatusCode.Conflict;
    }
  }

  return response.status;
}

type StartManagedWorkerInput = Connection & Allocation & ManagedWorkerClaim & { readonly runtime?: ManagedRuntimeSpec };

export async function startManagedSandboxWorker({
  sandbox,
  workspaceId,
  generation,
  ...claim
}: StartManagedWorkerInput): Promise<boolean> {
  const command = { workspaceId, generation, ...claim, action: ManagedSandboxWorkAction.Start };

  const status = await requestManagedWorkspace({ sandbox, command, method: HttpMethod.Post });

  if (status === HttpStatusCode.Gone) {
    return true;
  }

  if (status !== HttpStatusCode.Accepted) {
    throw new ManagedSandboxResponseError(status, command.action);
  }

  return false;
}

export async function touchManagedSandboxWorker({ sandbox, ...allocation }: Connection & Allocation): Promise<boolean> {
  const command = { ...allocation, action: ManagedSandboxWorkAction.Touch };

  const status = await requestManagedWorkspace({ sandbox, command, method: HttpMethod.Post });

  switch (status) {
    case HttpStatusCode.Gone:
      return true;
    case HttpStatusCode.NoContent:
    case HttpStatusCode.Conflict:
    case HttpStatusCode.Unavailable:
      return false;
    default:
      throw new ManagedSandboxResponseError(status, command.action);
  }
}

export async function releaseManagedSandboxWorker({
  sandbox,
  ...allocation
}: Connection & Allocation & { readonly launchRequested: boolean | null }): Promise<ManagedReleaseOutcome> {
  const isLaunchBound = allocation.launchRequested === true;
  const command = { ...allocation, isLaunchBound, action: ManagedSandboxWorkAction.Release };

  const status = await requestManagedWorkspace({ sandbox, command, method: HttpMethod.Post });

  switch (status) {
    case HttpStatusCode.NoContent:
      return ManagedReleaseOutcome.Completed;
    case HttpStatusCode.Gone:
      return ManagedReleaseOutcome.RecoveryRequired;
    case HttpStatusCode.Accepted:
      return ManagedReleaseOutcome.Pending;
    case HttpStatusCode.Conflict:
      return ManagedReleaseOutcome.Conflict;
    case HttpStatusCode.UnprocessableEntity:
      return ManagedReleaseOutcome.RepairRequired;
    default:
      return ManagedReleaseOutcome.Retryable;
  }
}

const DELETE_SLICE = Duration.seconds(10);
const DELETE_RECHECK = Duration.millis(250);

async function eraseWorkspaceSlice(input: RequestInput): Promise<boolean> {
  const status = await requestManagedWorkspace(input);

  if (status === HttpStatusCode.Accepted) {
    return false;
  }

  if (status !== HttpStatusCode.NoContent) {
    throw new ManagedSandboxResponseError(status, 'delete');
  }

  return true;
}

export async function destroySessionWorkspace({
  sandbox,
  workspaceId,
  environmentId,
  sessionId,
}: Connection & Session): Promise<boolean> {
  if (!hasInstalledWorkspaceService(sandbox)) {
    return true;
  }

  const command = { workspaceId, environmentId, sessionId };
  const deadline = DateTime.addDuration(DateTime.nowUnsafe(), DELETE_SLICE);
  const request = { sandbox, method: HttpMethod.Delete, command };

  while (!(await eraseWorkspaceSlice(request))) {
    if (DateTime.isGreaterThanOrEqualTo(DateTime.nowUnsafe(), deadline)) {
      return false;
    }

    await waitFor({ span: DELETE_RECHECK });
  }

  return true;
}
