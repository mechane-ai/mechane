import type { catalog, OperationInput } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { Result } from 'effect';
import type { ConsoleApi, Output } from './api.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import type { ReadKind } from './requests.ts';

type SharingCommands = {
  readonly api: ConsoleApi;
  readonly workspaceId: WorkspaceId;
  readonly refreshKind: (kind: ReadKind) => Promise<void>;
};

type Approval = Omit<OperationInput<typeof catalog.approveSharingRequest>, 'workspaceId'>;

export function createSharingCommands({ api, workspaceId, refreshKind }: SharingCommands) {
  return {
    async approve(input: Approval, redirectUri: string) {
      const result = await api('approveSharingRequest', { workspaceId, ...input });

      const registered = new URL(redirectUri);
      const destination = new URL(result.redirectUrl);
      const isRegisteredPath = registered.origin === destination.origin && registered.pathname === destination.pathname;
      const hasUserInfo = destination.username !== '' || destination.password !== '';

      if (!isRegisteredPath || hasUserInfo || destination.hash !== '') {
        return Result.fail(new ManagedResourceMismatch({}));
      }

      return Result.succeed(destination);
    },
    async revoke(grantId: Output<'listSharingGrants'>['items'][number]['grantId']) {
      const result = await api('revokeSharingGrant', { workspaceId, grantId });

      void Promise.allSettled([refreshKind('sharingGrants')]);

      return result;
    },
  };
}
