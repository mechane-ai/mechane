import type { ControlStore } from '@mechane/control-store';
import { catalog } from '@mechane/protocol';
import { validatedOperation } from '../validated-operation.ts';
import { requireSharingCredential } from './require-credential.ts';

type SharingStore = ControlStore['managed']['sharing'];

type Readers = {
  readonly sharing: SharingStore;
  readonly identityPolicy: Parameters<SharingStore['sharedAgent']>[0]['identityPolicy'];
};

export function createReaderOperations({ sharing, identityPolicy }: Readers) {
  return {
    readSharedAgent: validatedOperation({
      operation: catalog.readSharedAgent,
      run: async ({ caller }) =>
        await sharing.sharedAgent({ identityPolicy, tokenHash: requireSharingCredential(caller) }),
    }),
    listSharedAutomations: validatedOperation({
      operation: catalog.listSharedAutomations,
      run: async ({ caller }) =>
        await sharing.sharedAutomations({ identityPolicy, tokenHash: requireSharingCredential(caller) }),
    }),
    listSharedRuns: validatedOperation({
      operation: catalog.listSharedRuns,
      run: async ({ input, caller }) =>
        await sharing.sharedRuns({ identityPolicy, ...input, tokenHash: requireSharingCredential(caller) }),
    }),
    disconnectSharedGrant: validatedOperation({
      operation: catalog.disconnectSharedGrant,
      run: async ({ caller }) => await sharing.disconnect({ tokenHash: requireSharingCredential(caller) }),
    }),
  };
}
