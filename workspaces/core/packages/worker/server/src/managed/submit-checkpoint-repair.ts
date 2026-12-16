import type { ControlStore, InstalledSession, ManagedScope } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import {
  InstalledCheckpointRepair,
  SandboxRecoveryCheckpointRefusal,
  SandboxRecoveryCheckpointRefusalReason,
} from '@mechane/sandbox-wire';
import type { InstalledWorkspaceInspection } from '@mechane/sandbox-wire';
import { Option, Result, Schema } from 'effect';
import { readJsonBody } from '../http/body.ts';
import { ManagedHttpError } from './http-error.ts';
import { eligibleRepair } from './installed-inspection.ts';

type Access = Pick<ControlStore['auth'], 'getMembership'>;
type Sessions = Pick<ControlStore['managed']['sessions'], 'runtimeBinding'>;
type Allocations = Pick<ControlStore['managed']['worker']['allocations'], 'status'>;

type RepairInput = {
  readonly access: Access;
  readonly sessions: Sessions;
  readonly allocations: Allocations;
  readonly request: Request;
  readonly computer: InstalledSession & { readonly agentId: string };
  readonly owner: { readonly scope: ManagedScope; readonly authenticate: () => Promise<ManagedScope> };
  readonly readWorkspace: () => Promise<typeof InstalledWorkspaceInspection.Type | null>;
  readonly submit: (body: string) => Promise<Response>;
};

const matches = Schema.toEquivalence(InstalledCheckpointRepair);

export async function isComputerOwner(access: Access, scope: ManagedScope) {
  const membership = await access.getMembership({ principalId: scope.principalId, workspaceId: scope.workspaceId });

  return membership === 'owner';
}

async function reauthorizeRepair({ owner, access, sessions, computer }: RepairInput) {
  const scope = await owner.authenticate();

  if (scope.principalId !== owner.scope.principalId || scope.workspaceId !== computer.workspaceId) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'The original owner no longer has access');
  }

  const current = await sessions.runtimeBinding({ scope, id: computer.sessionId });

  if (
    !current.isInstalled ||
    current.agentId !== computer.agentId ||
    current.environmentId !== computer.environmentId
  ) {
    throw new ManagedHttpError(HttpStatusCode.NotFound, 'Session not found');
  }

  if (!(await isComputerOwner(access, scope))) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Computer repair requires a workspace owner');
  }
}

export async function submitCheckpointRepair(input: RepairInput): Promise<Response> {
  const { request, computer, submit, readWorkspace, allocations } = input;
  const submitted = Schema.decodeUnknownResult(InstalledCheckpointRepair, { onExcessProperty: 'error' })(
    await readJsonBody(request),
  );

  if (Result.isFailure(submitted)) {
    throw new ManagedHttpError(
      HttpStatusCode.BadRequest,
      'Expected the observed allocation, machine and file generations',
    );
  }

  const inspection = await readWorkspace();

  // Streaming the body and inspecting the provider can both outlive the original authorization.
  await reauthorizeRepair(input);

  const allocation = await allocations.status(computer);

  if (
    allocation?.state !== 'releasing' ||
    allocation.generation !== submitted.success.generation ||
    allocation.provider !== 'cloudflare'
  ) {
    throw new ManagedHttpError(HttpStatusCode.Conflict, 'The original allocation is not waiting for release');
  }

  if (inspection === null) {
    throw new ManagedHttpError(HttpStatusCode.Unavailable, 'The original computer could not be verified');
  }

  const target = eligibleRepair(allocation, inspection.observation);

  if (Option.isNone(target) || !matches(target.value, submitted.success)) {
    const reason = SandboxRecoveryCheckpointRefusalReason.WorkspaceChanged;
    const refused = SandboxRecoveryCheckpointRefusal.cases.RecoveryCheckpointRefused.make({ reason });

    return Response.json(refused, { status: HttpStatusCode.Conflict });
  }

  const body = Schema.encodeSync(Schema.fromJsonString(InstalledCheckpointRepair))(submitted.success);

  return await submit(body);
}
