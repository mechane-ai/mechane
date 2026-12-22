import type { ControlStore } from '@mechane/control-store';
import { catalog, EXO_WAKE_LONG_GRANT_DAYS, ExoPairPurpose, RequestConflict, RequestInvalid } from '@mechane/protocol';
import { DateTime, Duration, Schema } from 'effect';
import { sha256Hex } from '../managed/upload.ts';
import { completePairing, readPairing, wakeCredential } from './handoff.ts';
import type { ImportClient } from './handoff.ts';
import { reconcilePairings } from './pairing-recovery.ts';

const TICKET_MAX_MS = Duration.toMillis(Duration.days(1));
type Wakes = ControlStore['managed']['exoWakes'];
type ReviewInput = {
  readonly client: ImportClient;
  readonly principalId: string;
  readonly sessionId: string;
  readonly targets: Wakes['targets'];
};

export async function reviewPairing({ client, principalId, sessionId, targets }: ReviewInput) {
  const { id, exoWorkspaceId, expiresAt, ...scope } = await readPairing(client);
  const remaining = DateTime.toEpochMillis(expiresAt) - Date.now();

  if (remaining <= 0 || remaining > TICKET_MAX_MS || !client.ticket.startsWith(`exo_pair_${exoWorkspaceId}_`)) {
    throw new RequestInvalid({ reason: 'Request a fresh approval link from exo' });
  }

  const owner = { workspaceId: client.workspaceId, principalId };
  const candidates = await targets({ ...owner, ...scope });
  const request = { ...scope, workspace: exoWorkspaceId, grantDays: EXO_WAKE_LONG_GRANT_DAYS, expiresAt } as const;
  const approval = [owner, sessionId, client.ownerGithubId, id, client.ticket, request];

  const reviewed = await Promise.all(
    candidates.map(async (target) => {
      const claim = JSON.stringify([...approval, target]);
      const hash = await sha256Hex(new TextEncoder().encode(claim));

      return { ...target, digest: `sha256:${hash}` };
    }),
  );

  return { client, owner, grantId: id, request, targets: reviewed };
}

type Review = Awaited<ReturnType<typeof reviewPairing>>;
type Approval = {
  readonly review: Review;
  readonly sessionId: string;
  readonly digest: string;
  readonly wakes: Pick<Wakes, 'pair' | 'pendingPairings' | 'resolvePairings'>;
};

export function publicPairing({ request, targets }: Review) {
  return Schema.encodeSync(catalog.reviewExoPairing.output)({ ...request, targets });
}

export async function approvePairing({ review, digest, sessionId, wakes }: Approval) {
  const { client, owner, grantId, request, targets } = review;
  const target = targets.find((candidate) => candidate.sessionId === sessionId);

  if (target === undefined || target.digest !== digest || DateTime.toEpochMillis(request.expiresAt) <= Date.now()) {
    throw new RequestConflict({ reason: 'Review the current exo request and session before approving' });
  }

  // A new browser login can resume the same approval without changing the server credential.
  const binding = JSON.stringify([
    'exo-pair',
    owner,
    client.ownerGithubId,
    grantId,
    request,
    sessionId,
    target.agentId,
    target.revision,
  ]);
  const credential = wakeCredential({ client, binding });
  const tokenHash = await sha256Hex(new TextEncoder().encode(credential));
  const { grantDays, purpose } = request;
  const exoWorkspaceId = request.workspace;
  const ticketExpiresAt = DateTime.formatIso(request.expiresAt);
  const grant = { ...owner, sessionId, grantId, tokenHash, grantDays, exoWorkspaceId, ticketExpiresAt };
  const scope = (() => {
    if (purpose === ExoPairPurpose.Program) return { purpose, program: request.program };

    return { purpose };
  })();
  const approved = (() => {
    if (target.revision === undefined) return { ...grant, ...scope };

    return { ...grant, ...scope, revision: target.revision };
  })();
  const pending = await wakes.pendingPairings({ ...owner, sessionId });

  await reconcilePairings({ keys: client.keys, wakes, pending: pending.filter((row) => row.grantId !== grantId) });

  const expiresAt = await wakes.pair(approved);

  await completePairing({ client, grantId, sessionId, ...scope, credential, expiresAt });
  await wakes.resolvePairings({ exoWorkspaceId, accepted: [grantId], retired: [] });

  return Schema.encodeSync(catalog.approveExoPairing.output)({ isPaired: true, digest });
}
