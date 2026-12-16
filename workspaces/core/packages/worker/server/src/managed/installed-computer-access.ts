import type { ControlStore } from '@mechane/control-store';
import { HttpHeader, HttpStatusCode } from '@mechane/records';
import { INSTALLED_TOOL_CHECKPOINT } from '@mechane/sandbox-wire';
import { ManagedHttpError } from './http-error.ts';
import { requireWorkerWorkspace } from './work-auth.ts';

type WorkerRequest = {
  readonly store: ControlStore;
  readonly request: Request;
  readonly token: string;
  readonly sessionId: string;
  readonly resource: string;
  readonly access: 'observe' | 'tool';
};

export async function authorizeWorkerComputer({ store, request, token, sessionId, resource, access }: WorkerRequest) {
  if (request.headers.has(HttpHeader.ApiKey)) {
    throw new ManagedHttpError(HttpStatusCode.Forbidden, 'Use a single worker credential');
  }

  const { authorizeComputer } = store.managed.worker.allocations;
  const credential = { token, sessionId };
  const grant = await authorizeComputer({
    ...credential,
    access: resource === INSTALLED_TOOL_CHECKPOINT ? 'checkpoint' : access,
  });

  if (grant === null) {
    throw new ManagedHttpError(
      HttpStatusCode.Forbidden,
      'The workspace or worker lease does not allow this computer operation',
    );
  }

  requireWorkerWorkspace(request, grant.workspaceId);

  if (access === 'observe' || resource === INSTALLED_TOOL_CHECKPOINT) {
    return { grant };
  }

  const { workId, generation } = grant;

  // Reading the request body or resolving a process environment can outlive dispatch authority.
  async function verifyDispatch(): Promise<void> {
    const current = await authorizeComputer({ ...credential, access: 'tool' });

    if (current === null || current.generation !== generation || current.workId !== workId) {
      throw new ManagedHttpError(HttpStatusCode.Forbidden, 'The computer operation lost dispatch authority');
    }
  }

  return { grant, verifyDispatch };
}
