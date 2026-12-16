import { HttpMethod, HttpStatusCode, SandboxOperationId, WorkspaceId } from '@mechane/records';
import {
  INSTALLED_TOOL_DELIVERY,
  INSTALLED_TOOL_RECOVERY,
  InstalledToolDelivery,
  InstalledToolRecovery,
  ManagedWorkerSession,
} from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import type { SandboxObject } from '../sandbox-object.ts';
import { installedSessionIdentity } from '../workspace/installed-session-identity.ts';
import { readBody } from './read-body.ts';
import { passiveSandboxStub, sandboxStub } from './settings.ts';
import type { SandboxBinding } from './settings.ts';
export type SandboxServiceEnvironment = SandboxBinding<SandboxObject>;

export const InstalledSession = Schema.Struct({ ...ManagedWorkerSession.fields, workspaceId: WorkspaceId });

type BoundSessionInput = {
  readonly session: typeof InstalledSession.Type;
  readonly environment: SandboxServiceEnvironment;
};

export async function boundManagedSandbox({ environment, session }: BoundSessionInput) {
  const { name, owner } = installedSessionIdentity(session);
  const stub = sandboxStub({ environment, name });

  await stub.bindManagedOwner({ owner });

  return { stub, owner };
}

type WorkspaceRead = BoundSessionInput & { readonly segments: ReadonlyArray<string>; readonly request: Request };

export async function accessExistingWorkspace({ request, environment, session, segments }: WorkspaceRead) {
  const [resource, action, id] = segments;
  const { method } = request;
  const path = segments.join('/');

  if (method === HttpMethod.Post && (path === INSTALLED_TOOL_RECOVERY || path === INSTALLED_TOOL_DELIVERY)) {
    const { name, owner } = installedSessionIdentity(session);
    const stub = passiveSandboxStub({ environment, name });
    const body = await readBody(request);

    if (path === INSTALLED_TOOL_RECOVERY) {
      const identity = Schema.decodeUnknownSync(InstalledToolRecovery)(body);

      return Response.json(await stub.recoverAllocationToolResult({ owner, ...identity }));
    }

    const delivery = Schema.decodeUnknownSync(InstalledToolDelivery)(body);

    await stub.reconcileAllocationToolResult({ owner, ...delivery });

    return new Response(null, { status: HttpStatusCode.NoContent });
  }

  if (method !== HttpMethod.Get || resource !== 'workspace') {
    return null;
  }

  const inspection = action === 'inspection' && segments.length === 2;
  const receipt = action === 'recovery-checkpoints' && segments.length === 3;

  if (!inspection && !receipt && segments.length !== 1) {
    return null;
  }

  const { name, owner } = installedSessionIdentity(session);
  const stub = passiveSandboxStub({ environment, name });

  if (receipt) {
    const operationId = Schema.decodeUnknownSync(SandboxOperationId)(id);

    return readResponse(await stub.readRecoveryCheckpoint({ owner, operationId }));
  }

  if (inspection) {
    return readResponse(await stub.inspectManagedWorkspace({ owner }));
  }

  return readResponse(await stub.readManagedReport({ owner }));
}

export function readResponse(value: unknown): Response {
  if (value === null) {
    return Response.json({ error: 'NotFound' }, { status: HttpStatusCode.NotFound });
  }

  return Response.json(value);
}
