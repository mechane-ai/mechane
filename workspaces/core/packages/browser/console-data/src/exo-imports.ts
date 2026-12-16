import { ExoImportTicket } from '@mechane/protocol';
import type { catalog, OperationInput } from '@mechane/protocol';
import { RecordId } from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import { Result, Schema } from 'effect';
import type { ConsoleApi } from './api.ts';
import { ManagedResourceMismatch } from './managed-errors.ts';

const FRAGMENT = '#exo-install=';
const PENDING_IMPORT = 'mechane:exo-install';
const ExoInstallId = RecordId.pipe(Schema.brand('ExoInstallId'));
const PendingImport = Schema.fromJsonString(Schema.Struct({ requestId: ExoInstallId, ticket: ExoImportTicket }));

export function captureExoImport(): void {
  const { hash, pathname } = globalThis.location;

  if (!hash.startsWith(FRAGMENT)) {
    return;
  }

  const requestId = ExoInstallId.make(crypto.randomUUID());
  const ticket = hash.slice(FRAGMENT.length);

  globalThis.history.replaceState(globalThis.history.state, '', `${pathname}?exoInstall=${requestId}`);

  if (Schema.is(ExoImportTicket)(ticket)) {
    try {
      sessionStorage.setItem(PENDING_IMPORT, JSON.stringify({ requestId, ticket }));
    } catch {
      globalThis.history.replaceState(globalThis.history.state, '', `${pathname}?exoInstall=unavailable`);
    }
  }
}

function pendingImport(requestId: string) {
  const stored = Result.try(() => sessionStorage.getItem(PENDING_IMPORT));

  if (Result.isFailure(stored)) {
    return null;
  }

  const decoded = Schema.decodeUnknownResult(PendingImport)(stored.success);

  if (Result.isSuccess(decoded) && decoded.success.requestId === requestId) {
    return decoded.success;
  }

  return null;
}

export function exoImportTicket(requestId: string): typeof ExoImportTicket.Type {
  const current = pendingImport(requestId);

  if (current === null) {
    throw new Error('Reopen the installation request from exo in this tab.');
  }

  return current.ticket;
}

export function removeExoImport(requestId: string): void {
  if (pendingImport(requestId) !== null) {
    sessionStorage.removeItem(PENDING_IMPORT);
  }
}

type ExoInstallation = Omit<OperationInput<typeof catalog.installExoImport>, 'workspaceId' | 'ticket'>;

export function createExoImportCommand(api: ConsoleApi, workspaceId: WorkspaceId) {
  return async (requestId: string, input: ExoInstallation): Promise<void> => {
    const ticket = exoImportTicket(requestId);
    const installed = await api('installExoImport', { workspaceId, ticket, ...input });

    if (!installed.isInstalled || installed.sourceId !== input.sourceId) {
      throw new ManagedResourceMismatch({});
    }
  };
}
