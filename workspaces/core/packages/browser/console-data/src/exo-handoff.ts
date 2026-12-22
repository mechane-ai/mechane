import { ExoImportTicket, ExoPairingTicket } from '@mechane/protocol';
import { RecordId } from '@mechane/records';
import { Result, Schema } from 'effect';
import type { ReadRequest } from './requests.ts';

const handoffs = {
  exoImports: { fragment: '#exo-install=', query: 'exoInstall', key: 'mechane:exo-install', ticket: ExoImportTicket },
  exoPairing: { fragment: '#exo-pair=', query: 'exoPair', key: 'mechane:exo-pair', ticket: ExoPairingTicket },
} as const;

export type ExoHandoff = Pick<ReadRequest<keyof typeof handoffs>, 'kind' | 'requestId'>;
const ExoHandoffId = RecordId.pipe(Schema.brand('ExoHandoffId'));
const PendingRequest = Schema.fromJsonString(
  Schema.Struct({ requestId: ExoHandoffId, ticket: Schema.Union([ExoImportTicket, ExoPairingTicket]) }),
);

/** Only a tab-local reference survives in the sign-in return URL. */
export function captureExoHandoff(): void {
  const { hash, pathname } = globalThis.location;
  const handoff = Object.values(handoffs).find(({ fragment }) => hash.startsWith(fragment));

  if (handoff === undefined) {
    return;
  }

  const requestId = ExoHandoffId.make(crypto.randomUUID());
  const ticket = hash.slice(handoff.fragment.length);

  globalThis.history.replaceState(globalThis.history.state, '', `${pathname}?${handoff.query}=${requestId}`);

  if (Schema.is(handoff.ticket)(ticket)) {
    try {
      sessionStorage.setItem(handoff.key, JSON.stringify({ requestId, ticket }));
    } catch {
      globalThis.history.replaceState(globalThis.history.state, '', `${pathname}?${handoff.query}=unavailable`);
    }
  }
}

function pendingTicket({ kind, requestId }: ExoHandoff) {
  const stored = Result.try(() => sessionStorage.getItem(handoffs[kind].key));

  if (Result.isFailure(stored)) {
    return null;
  }

  const decoded = Schema.decodeUnknownResult(PendingRequest)(stored.success);

  if (Result.isSuccess(decoded) && decoded.success.requestId === requestId) {
    return decoded.success.ticket;
  }

  return null;
}

export function exoTicket({ kind, requestId }: ExoHandoff) {
  const ticket = pendingTicket({ kind, requestId });

  if (!Schema.is(handoffs[kind].ticket)(ticket)) {
    throw new Error('Reopen the request from exo in this tab.');
  }

  return ticket;
}

export function removeExoHandoff({ kind, requestId }: ExoHandoff): void {
  if (pendingTicket({ kind, requestId }) !== null) {
    sessionStorage.removeItem(handoffs[kind].key);
  }
}
