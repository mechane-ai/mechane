import { ConsoleSessionComputer, consoleSessionComputerPath } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import type { ConsoleApi } from './api.ts';
import { exoImportTicket } from './exo-imports.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import { loadManagedAttention, loadManagedHistory } from './managed-reads.ts';
import type { ManagedClient } from './managed-reads.ts';
import type { ReadRequest, TabReadKind } from './requests.ts';

type TabReader = { readonly api: ConsoleApi; readonly managedClient: ManagedClient; readonly workspaceId: WorkspaceId };

export function createTabReader({ api, managedClient, workspaceId }: TabReader) {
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
      case 'sessionComputer': {
        const path = consoleSessionComputerPath({ workspaceId, ...request });
        const url = new URL(path, managedClient.baseURL);
        const wire = await managedClient.get<unknown>(url.href, { signal: requestSignal });

        return await Schema.decodeUnknownPromise(ConsoleSessionComputer, { onExcessProperty: 'error' })(wire);
      }
      case 'sessionEvents':
        return await loadManagedHistory(managedClient, request, requestSignal);
    }
  };
}
