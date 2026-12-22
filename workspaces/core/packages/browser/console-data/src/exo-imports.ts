import type { catalog, OperationInput } from '@mechane/protocol';
import type { WorkspaceId } from '@mechane/records';
import { Result } from 'effect';
import type { ConsoleApi } from './api.ts';
import { exoTicket, removeExoHandoff } from './exo-handoff.ts';
import type { ExoHandoff } from './exo-handoff.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';
import type { ReadRequest, TabReadKind } from './requests.ts';

type Installation = Omit<OperationInput<typeof catalog.installExoImport>, 'workspaceId' | 'ticket'> &
  Pick<ReadRequest<'exoImports'>, 'requestId'>;
type Pairing = Omit<OperationInput<typeof catalog.approveExoPairing>, 'workspaceId' | 'ticket'> &
  Pick<ReadRequest<'exoPairing'>, 'requestId'>;

type ExoCommands = {
  readonly api: ConsoleApi;
  readonly workspaceId: WorkspaceId;
  readonly forgetTabReads: (matches: (candidate: ReadRequest<TabReadKind>) => boolean) => void;
};

export function createExoCommands({ api, workspaceId, forgetTabReads }: ExoCommands) {
  return {
    async install({ requestId, ...input }: Installation) {
      const ticket = exoTicket({ kind: 'exoImports', requestId });
      const installed = await api('installExoImport', { workspaceId, ticket, ...input });

      if (!installed.isInstalled || installed.sourceId !== input.sourceId) {
        return Result.fail(new ManagedResourceMismatch({}));
      }

      return Result.succeed(undefined);
    },
    async pair({ requestId, ...input }: Pairing) {
      const ticket = exoTicket({ kind: 'exoPairing', requestId });
      const approved = await api('approveExoPairing', { workspaceId, ticket, ...input });

      if (!approved.isPaired || approved.digest !== input.digest) {
        return Result.fail(new ManagedResourceMismatch({}));
      }

      return Result.succeed(undefined);
    },
    close({ kind, requestId }: ExoHandoff) {
      removeExoHandoff({ kind, requestId });
      forgetTabReads((request) => request.kind === kind && request.requestId === requestId);
    },
  };
}
