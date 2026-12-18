import { catalog, EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, RequestInvalid, TokenPrefix } from '@mechane/protocol';
import type { CredentialValue } from '@mechane/protocol';
import { hashAuthToken } from '@mechane/runtime';
import { Duration, Redacted, Schema } from 'effect';
import { createHmac } from 'node:crypto';
import { installImportAccess, prepareImportAccess } from './command.ts';
import { claimEnrollment, completeImport } from './handoff.ts';
import type { Review } from './review.ts';
import { ensureImportSession } from './session.ts';

type Services = Parameters<typeof ensureImportSession>[0]['env'];
type Source = Review['items'][number];
type ImportRequest = { readonly review: Review; readonly services: Services; readonly garminKey?: CredentialValue };
type Assignment = ImportRequest & { readonly source: Source };
type Approval = ImportRequest & { readonly digest: string; readonly sourceId: string };

const GRANT_DURATION = Duration.days(EXO_WAKE_LONG_GRANT_DAYS);
const GRANT_MS = Duration.toMillis(GRANT_DURATION);

async function assign({ review, source, services, garminKey }: Assignment) {
  const { principalId, client, exoWorkspaceId } = review;
  const { sourceId, agentId, programDigest, sourceKind } = source;
  const owner = { workspaceId: client.workspaceId, principalId };
  const session = await ensureImportSession({
    env: services,
    ...owner,
    batchId: review.batchId,
    sourceId,
    agentId,
    sourceKind,
    garminSchema: source.garmin?.schema,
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
    workspace: exoWorkspaceId,
    source,
    garminKey,
  };
}

// The same approved enrollment can resume after either server loses its reply.
function wakeCredential(review: Review, target: Awaited<ReturnType<typeof assign>>) {
  const { batchId, client, principalId } = review;
  const { source, sessionId, grantId } = target;
  const { sourceId, agentId } = source;
  const binding = JSON.stringify([batchId, client.workspaceId, principalId, sourceId, agentId, sessionId, grantId]);
  const signature = createHmac('sha256', Redacted.value(client.keys.wake)).update(binding).digest('base64url');

  return TokenPrefix.ExoWake + signature;
}

async function enroll(assignment: Assignment) {
  const { source, review } = assignment;
  const target = await assign(assignment);
  const prepared = await prepareImportAccess(target);
  const credential = wakeCredential(review, target);
  const { grantId, sessionId } = target;
  const handoff = { client: review.client, sourceId: source.sourceId, grantId, sessionId };

  const enrollmentKey = await claimEnrollment({
    ...handoff,
    credential,
    commandDigest: prepared.commandDigest,
    programDigest: source.programDigest,
    expiresAt: new Date(Date.now() + GRANT_MS).toISOString(),
  });

  const grant = await installImportAccess({
    ...target,
    prepared,
    enrollmentKey,
    batchId: review.batchId,
    tokenHash: hashAuthToken(credential),
  });

  if (grant.commandDigest !== prepared.commandDigest) {
    throw new RequestConflict({ reason: 'Check the approved assignment before scheduling exo imports' });
  }

  await completeImport(handoff);
}

export async function installImport({ digest, sourceId, ...request }: Approval) {
  const { review, garminKey } = request;
  const source = review.items.find((candidate) => candidate.sourceId === sourceId);

  if (source === undefined || digest !== review.digest) {
    throw new RequestConflict({ reason: 'Review the updated exo imports before approving again' });
  }

  const needsKey = source.sourceKind === 'protected-stream' && source.grantId === null && !source.replaces;

  if (garminKey !== undefined && !needsKey) {
    throw new RequestInvalid({ reason: 'Only a new Garmin import can accept a personal key' });
  }

  if (!source.isInstalled) {
    if (needsKey && garminKey === undefined) {
      throw new RequestInvalid({ reason: 'Enter your Garmin Personal key to install this import' });
    }

    await enroll({ ...request, source });
  }

  return Schema.encodeSync(catalog.installExoImport.output)({ sourceId: source.sourceId, isInstalled: true });
}
