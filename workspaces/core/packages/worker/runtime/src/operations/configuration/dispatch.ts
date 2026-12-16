import { catalog, RequestInvalid, WorkspaceDispatch } from '@mechane/protocol';
import { Schema } from 'effect';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

export function createDispatchOperations({ store, isRecoveryIssuer }: ConfigurationOperationsInput) {
  const dispatch = store.managed.installed.dispatch;
  const encodeDispatch = Schema.encodeSync(WorkspaceDispatch);

  return {
    showWorkspaceDispatch: validatedOperation({
      operation: catalog.showWorkspaceDispatch,
      run: async ({ input, caller }) => {
        const actor = requireAuthenticated(caller);
        const state = await dispatch.show({ ...input, principalId: actor.principalId });

        return encodeDispatch(state);
      },
    }),
    setWorkspaceDispatch: validatedOperation({
      operation: catalog.setWorkspaceDispatch,
      run: async ({ input, caller }) => {
        const { principalId, keyId: credentialId } = requireAuthenticated(caller);
        const state = await dispatch.set({ ...input, principalId, credentialId });

        return encodeDispatch(state);
      },
    }),
    recoverWorkspaceDispatch: validatedOperation({
      operation: catalog.recoverWorkspaceDispatch,
      run: async ({ input, caller }) => {
        const { principalId, keyId: credentialId } = requireAuthenticated(caller);

        if (!isRecoveryIssuer(input)) {
          throw new RequestInvalid({ reason: 'choose a trusted OIDC source with stable subjects for this workspace' });
        }

        const state = await dispatch.recover({ ...input, principalId, credentialId });

        return encodeDispatch(state);
      },
    }),
    finishWorkspaceDispatchRecovery: validatedOperation({
      operation: catalog.finishWorkspaceDispatchRecovery,
      run: async ({ input, caller }) => {
        const { principalId, keyId: credentialId } = requireAuthenticated(caller);
        const state = await dispatch.finishRecovery({ ...input, principalId, credentialId });

        return encodeDispatch(state);
      },
    }),
  };
}
