import { catalog, WorkspaceDispatch } from '@mechane/protocol';
import { Schema } from 'effect';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

export function createDispatchOperations({ store }: ConfigurationOperationsInput) {
  const dispatch = store.managed.installed.dispatch;

  return {
    showWorkspaceDispatch: validatedOperation({
      operation: catalog.showWorkspaceDispatch,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);
        const state = await dispatch.show({ ...input, principalId: actor.principalId });

        return Schema.encodeSync(WorkspaceDispatch)(state);
      },
    }),
    setWorkspaceDispatch: validatedOperation({
      operation: catalog.setWorkspaceDispatch,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);
        const state = await dispatch.set({ ...input, principalId: actor.principalId, credentialId: actor.keyId });

        return Schema.encodeSync(WorkspaceDispatch)(state);
      },
    }),
  };
}
