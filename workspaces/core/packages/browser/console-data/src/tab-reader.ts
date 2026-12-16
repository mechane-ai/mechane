import type { WorkspaceId } from '@mechane/records';
import type { ConsoleApi } from './api.ts';
import { exoImportTicket } from './exo-imports.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import { loadManagedAttention, loadManagedHistory } from './managed-reads.ts';
import type { ManagedClient } from './managed-reads.ts';
import type { ReadRequest, TabReadKind } from './requests.ts';
import { loadSessionComputer } from './session-computer.ts';

type TabReader = {
  readonly api: ConsoleApi;
  readonly managedClient: ManagedClient;
  readonly workspaceId: WorkspaceId;
  readonly scope: string;
};

export function createTabReader({ api, managedClient, workspaceId, scope }: TabReader) {
  return async function readTabPage(request: ReadRequest<TabReadKind>, requestSignal: AbortSignal) {
    switch (request.kind) {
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
      case 'exoImports': {
        const ticket = exoImportTicket(request.requestId);

        return await api('reviewExoImports', { workspaceId, ticket }, requestSignal);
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
