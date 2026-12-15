import { catalog, EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, RequestInvalid } from '@mechane/protocol';
import { hashAuthToken } from '@mechane/runtime';
import { DateTime, Schema } from 'effect';
import { EXO_IMPORT_LAUNCHER_FINGERPRINT, fetchImportProgram } from './command.ts';
import { readManifest } from './handoff.ts';
import type { ExoManifest, ExoSource, ImportClient } from './handoff.ts';

type ReviewInput = { readonly client: ImportClient; readonly principalId: string; readonly sessionId: string };

function assertSource(source: ExoSource, workspaceId: string) {
  const previous = [
    source.grantId,
    source.workspaceId,
    source.sessionId,
    source.previousTokenHash,
    source.programDigest,
  ];

  if (previous.every((value) => value === null)) {
    return;
  }

  if (previous.some((value) => value === null) || source.workspaceId !== workspaceId) {
    throw new RequestConflict({ reason: 'Renew each exo import in its original workspace' });
  }
}

function assertManifest(manifest: ExoManifest, { ticket, workspaceId }: ImportClient) {
  const { items, exoWorkspaceId, expiresAt } = manifest;

  if (DateTime.toEpochMillis(expiresAt) <= Date.now() || !ticket.startsWith(`${exoWorkspaceId}_`)) {
    throw new RequestInvalid({ reason: 'Request a fresh installation link from exo' });
  }

  const agents = new Set(items.map((source) => source.agentId));
  const sources = new Set(items.map((source) => source.sourceId));

  if (agents.size !== items.length || sources.size !== items.length) {
    throw new RequestConflict({ reason: 'Each exo import needs a separate source and agent' });
  }

  for (const source of items) {
    assertSource(source, workspaceId);
  }
}

async function currentProgram({ items }: ExoManifest) {
  if (!items.some((source) => source.programDigest === null)) {
    return null;
  }

  return await fetchImportProgram();
}

function reviewItem(source: ExoSource, program: Awaited<ReturnType<typeof currentProgram>>) {
  if (source.programDigest !== null) {
    return { ...source, programDigest: source.programDigest };
  }

  if (program === null) {
    throw new RequestConflict({ reason: 'The import program is unavailable for review' });
  }

  return { ...source, programDigest: `sha256:${program.fingerprint}` };
}

type ReviewedSource = ReturnType<typeof reviewItem>;

// Completing one source must not invalidate approval of the remaining sources.
function approvalFields(source: ReviewedSource) {
  return [
    source.sourceId,
    source.agentId,
    source.sourceKind,
    source.label,
    source.historyMonths,
    source.workspaceId,
    source.sessionId,
    source.grantId,
    source.previousTokenHash,
    source.programDigest,
  ];
}

export async function reviewImports({ client, principalId, sessionId }: ReviewInput) {
  const manifest = await readManifest(client);

  assertManifest(manifest, client);

  const program = await currentProgram(manifest);
  const items = manifest.items.map((source) => reviewItem(source, program));
  const { batchId, exoWorkspaceId } = manifest;
  const expiresAt = DateTime.formatIso(manifest.expiresAt);
  const claim = JSON.stringify([
    principalId,
    sessionId,
    client.workspaceId,
    client.ownerGithubId,
    batchId,
    exoWorkspaceId,
    expiresAt,
    EXO_WAKE_LONG_GRANT_DAYS,
    EXO_IMPORT_LAUNCHER_FINGERPRINT,
    items.map(approvalFields),
  ]);
  const digest = `sha256:${hashAuthToken(claim)}`;

  return { client, principalId, batchId, exoWorkspaceId, items, expiresAt: manifest.expiresAt, digest, program };
}

export type Review = Awaited<ReturnType<typeof reviewImports>>;

export function publicReview({ digest, exoWorkspaceId, items, expiresAt }: Review) {
  return Schema.encodeSync(catalog.reviewExoImports.output)({
    digest,
    workspace: exoWorkspaceId,
    grantDays: EXO_WAKE_LONG_GRANT_DAYS,
    expiresAt,
    items: items.map((source) => ({
      name: source.label,
      sourceId: source.sourceId,
      agentId: source.agentId,
      programDigest: source.programDigest,
      historyMonths: source.historyMonths,
      isRenewal: source.grantId !== null,
      isInstalled: source.isInstalled,
    })),
  });
}
