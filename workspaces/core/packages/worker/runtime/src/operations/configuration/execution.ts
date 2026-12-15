import type { ManagedScope } from '@mechane/control-store';
import { catalog } from '@mechane/protocol';
import { Option } from 'effect';
import type { AuthenticatedCaller } from '../types.ts';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import { executionAccessWire } from './presentation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

function commandGrantScope(workspaceId: string, actor: AuthenticatedCaller): ManagedScope {
  const scope = { workspaceId, principalId: actor.principalId, isAdmin: false };

  if (actor.authKind === 'key') {
    return { ...scope, apiKeyId: actor.keyId };
  }

  return scope;
}

export function createExecutionOperations({ store }: ConfigurationOperationsInput) {
  const configure = store.managed.installed.commandAccess.set;

  return {
    showManagedCommandAccess: validatedOperation({
      operation: catalog.showManagedCommandAccess,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);

        const scope = commandGrantScope(input.workspaceId, actor);
        const access = await store.managed.installed.commandAccess.get({ ...input, scope });

        return executionAccessWire(access);
      },
    }),
    installManagedWakeCommand: validatedOperation({
      operation: catalog.installManagedWakeCommand,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);
        const { workspaceId, replaceGrantId, ...grant } = input;
        const scope = commandGrantScope(workspaceId, actor);

        const saved = await configure({ scope, ...grant, replaceGrantId: Option.getOrNull(replaceGrantId) });

        return executionAccessWire(saved);
      },
    }),
    configureManagedCommandAccess: validatedOperation({
      operation: catalog.configureManagedCommandAccess,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);
        const access = await configure({
          scope: commandGrantScope(input.workspaceId, actor),
          agentId: input.agentId,
          granteePrincipalId: input.granteePrincipalId,
          access: Option.getOrNull(input.access),
        });

        return executionAccessWire(access);
      },
    }),
  };
}
