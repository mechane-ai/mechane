import { ManagedAgentId } from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import type { ConsoleApi, Output } from './api.ts';
import { exoTicket } from './exo-handoff.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import { loadManagedAttention, loadManagedHistory } from './managed-reads.ts';
import type { ManagedAttention, ManagedClient, ManagedHistoryPage } from './managed-reads.ts';
import type { ProgramReadKind, ReadRequest, TabReadKind } from './requests.ts';
import { loadSessionComputer } from './session-computer.ts';
import type { ComputerReport } from './session-computer.ts';

export type TabValues = {
  readonly programs: Output<'listPrograms'>;
  readonly program: Output<'showProgram'>;
  readonly programAccess: Output<'getProgramAccess'>;
  readonly programRuns: Output<'listProgramRuns'>;
  readonly exoImports: Output<'reviewExoImports'>;
  readonly exoPairing: Output<'reviewExoPairing'>;
  readonly sessionComputer: ComputerReport;
  readonly mcpConnections: Output<'listMcpConnections'>;
  readonly sharingPreview: Output<'previewSharingRequest'>;
  readonly sharingGrants: Output<'listSharingGrants'>;
  readonly exoWakeRequest: Output<'getExoWakeRequest'>;
  readonly attention: ManagedAttention;
  readonly sessionEvents: ManagedHistoryPage;
};

type TabReader = {
  readonly api: ConsoleApi;
  readonly managedClient: ManagedClient;
  readonly workspaceId: WorkspaceId;
  readonly scope: string;
};

type ReadProgramInput = Pick<TabReader, 'api' | 'workspaceId'> & {
  readonly request: ReadRequest<ProgramReadKind>;
  readonly signal: AbortSignal;
};

async function readProgram({ api, workspaceId, request, signal }: ReadProgramInput) {
  const agentId = ManagedAgentId.make(request.agentId);

  if (request.kind === 'programs') {
    const page = await api('listPrograms', { workspaceId, agentId }, signal);

    if (page.programs.some((program) => program.agentId !== agentId)) {
      throw new ManagedResourceMismatch({});
    }

    return page;
  }

  const target = { workspaceId, agentId, name: request.name };

  if (request.kind === 'programAccess') {
    const access = await api('getProgramAccess', target, signal);

    if (access.agentId !== agentId || access.name !== request.name) {
      throw new ManagedResourceMismatch({});
    }

    return access;
  }

  if (request.kind === 'programRuns') {
    return await api('listProgramRuns', target, signal);
  }

  const input = request.revision === undefined ? target : { ...target, revision: request.revision };
  const detail = await api('showProgram', input, signal);

  if (
    detail.program.agentId !== agentId ||
    detail.program.name !== request.name ||
    detail.revision.revision !== (request.revision ?? detail.program.headRevision)
  ) {
    throw new ManagedResourceMismatch({});
  }

  return detail;
}

export function createTabReader({ api, managedClient, workspaceId, scope }: TabReader) {
  return async function readTabPage(request: ReadRequest<TabReadKind>, requestSignal: AbortSignal) {
    switch (request.kind) {
      case 'programs':
      case 'program':
      case 'programAccess':
      case 'programRuns':
        return await readProgram({ api, workspaceId, request, signal: requestSignal });
      case 'exoWakeRequest': {
        const wake = await api(
          'getExoWakeRequest',
          { workspaceId, sessionId: request.sessionId, requestId: request.requestId },
          requestSignal,
        );

        if (wake.agentId !== request.agentId || wake.requestId !== request.requestId) {
          throw new ManagedResourceMismatch({});
        }

        return wake;
      }
      case 'sharingPreview':
        return await api('previewSharingRequest', { requestId: request.requestId }, requestSignal);
      case 'exoImports':
      case 'exoPairing': {
        const ticket = exoTicket(request);
        const review = request.kind === 'exoImports' ? 'reviewExoImports' : 'reviewExoPairing';

        return await api(review, { workspaceId, ticket }, requestSignal);
      }
      case 'mcpConnections':
        return await api('listMcpConnections', { workspaceId }, requestSignal);
      case 'sharingGrants':
        return await api('listSharingGrants', { workspaceId }, requestSignal);
      case 'attention':
        return await loadManagedAttention(managedClient, request, requestSignal);
      case 'sessionComputer':
        return await loadSessionComputer({ client: managedClient, workspaceId, scope }, request, requestSignal);
      case 'sessionEvents':
        return await loadManagedHistory(managedClient, request, requestSignal);
    }
  };
}
