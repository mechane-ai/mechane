import { catalog, EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, TokenPrefix } from '@mechane/protocol';
import { hashAuthToken } from '@mechane/runtime';
import { Duration, Redacted, Schema } from 'effect';
import { createHmac } from 'node:crypto';
import { installImportCommand, prepareImportCommand } from './command.ts';
import { claimEnrollment, completeImport } from './handoff.ts';
import type { Review } from './review.ts';
import { ensureImportSession } from './session.ts';

type Services = Parameters<typeof ensureImportSession>[0]['env'];
type Source = Review['items'][number];
type Assignment = { readonly review: Review; readonly source: Source; readonly services: Services };
type Approval = {
  readonly digest: string;
  readonly sourceId: string;
  readonly review: Review;
  readonly services: Services;
};

const GRANT_DURATION = Duration.days(EXO_WAKE_LONG_GRANT_DAYS);
const GRANT_MS = Duration.toMillis(GRANT_DURATION);

async function assign({ review, source, services }: Assignment) {
  const { principalId, client, exoWorkspaceId } = review;
  const { sourceId, agentId, programDigest } = source;
  const owner = { workspaceId: client.workspaceId, principalId, agentId, sourceId };
  const session = await ensureImportSession({
    env: services,
    ...owner,
    fingerprint: programDigest.slice('sha256:'.length),
    collector: review.program?.collector ?? null,
    renewSessionId: source.sessionId,
  });

  if (source.grantId !== null && (session.grantId !== source.grantId || session.sessionId !== source.sessionId)) {
    throw new RequestConflict({ reason: 'The approved renewal targets a different grant' });
  }

  return {
    ...owner,
    store: services.store,
    managedAgentId: session.managedAgentId,
    sessionId: session.sessionId,
    grantId: session.grantId,
    isRenewal: source.grantId !== null,
    workspace: exoWorkspaceId,
    programDigest,
  };
}

// The same approved enrollment can resume after either server loses its reply.
function wakeCredential(review: Review, target: Awaited<ReturnType<typeof assign>>) {
  const { batchId, client, principalId } = review;
  const { sourceId, agentId, sessionId, grantId } = target;
  const binding = JSON.stringify([batchId, client.workspaceId, principalId, sourceId, agentId, sessionId, grantId]);
  const signature = createHmac('sha256', Redacted.value(client.keys.wake)).update(binding).digest('base64url');

  return TokenPrefix.ExoWake + signature;
}

async function enroll(assignment: Assignment) {
  const { source, review } = assignment;
  const target = await assign(assignment);
  const prepared = await prepareImportCommand(target);
  const credential = wakeCredential(review, target);
  const { sourceId, grantId, sessionId } = target;
  const handoff = { client: review.client, sourceId, grantId, sessionId };

  const enrollmentKey = await claimEnrollment({
    ...handoff,
    credential,
    commandDigest: prepared.commandDigest,
    programDigest: source.programDigest,
    expiresAt: new Date(Date.now() + GRANT_MS).toISOString(),
  });

  const grant = await installImportCommand({
    ...target,
    prepared,
    enrollmentKey,
    batchId: review.batchId,
    tokenHash: hashAuthToken(credential),
    previousTokenHash: source.previousTokenHash,
  });

  if (grant.commandDigest !== prepared.commandDigest) {
    throw new RequestConflict({ reason: 'Check the installed command before scheduling exo imports' });
  }

  await completeImport(handoff);
}

export async function installImport({ digest, sourceId, review, services }: Approval) {
  const source = review.items.find((candidate) => candidate.sourceId === sourceId);

  if (source === undefined || digest !== review.digest) {
    throw new RequestConflict({ reason: 'Review the updated exo imports before approving again' });
  }

  if (!source.isInstalled) {
    await enroll({ review, source, services });
  }

  return Schema.encodeSync(catalog.installExoImport.output)({ sourceId: source.sourceId, isInstalled: true });
}
