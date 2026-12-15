import { catalog } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import { beginAuthorization } from './authorization.ts';
import { disconnect, readConnection } from './grant.ts';
import { browserOwner, listConnections } from './registry.ts';
import type { Registry } from './registry.ts';

export function createMcpOperations(registry: Registry) {
  return {
    listMcpConnections: validatedOperation({
      operation: catalog.listMcpConnections,
      run: async ({ input, caller }) => await listConnections(registry, browserOwner(caller, input.workspaceId)),
    }),
    authorizeMcpConnection: validatedOperation({
      operation: catalog.authorizeMcpConnection,
      run: async ({ input, caller }) => {
        const owner = browserOwner(caller, input.workspaceId);

        return await beginAuthorization({ ...registry, ...owner, serverId: input.id }, input.allowedTools);
      },
    }),
    disconnectMcpConnection: validatedOperation({
      operation: catalog.disconnectMcpConnection,
      run: async ({ input, caller }) => {
        const owner = browserOwner(caller, input.workspaceId);

        return await disconnect({ ...registry, ...owner, serverId: input.id });
      },
    }),
    readMcpConnection: validatedOperation({
      operation: catalog.readMcpConnection,
      run: async ({ input, caller }) => {
        const owner = browserOwner(caller, input.workspaceId);

        return await readConnection({ ...registry, ...owner, serverId: input.id }, input);
      },
    }),
  };
}
