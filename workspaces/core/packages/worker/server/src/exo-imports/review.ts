import type { ControlStore } from '@mechane/control-store';
import { catalog, EXO_WAKE_LONG_GRANT_DAYS, RequestConflict, RequestInvalid } from '@mechane/protocol';
import { Array, DateTime, Option, Schema } from 'effect';
import { sha256Hex } from '../managed/upload.ts';
import { EXO_IMPORT_LAUNCHER_FINGERPRINT, fetchImportProgram } from './command.ts';
import { readManifest } from './handoff.ts';
import type { ApprovedSource, ExoManifest, ExoSource, ImportClient } from './handoff.ts';

type ReviewInput = {
  readonly client: ImportClient;
  readonly principalId: string;
  readonly sessionId: string;
  readonly reviewUpdate: ControlStore['managed']['exoImports']['reviewUpdate'];
};

function assertSource(source: ExoSource, workspaceId: string) {
  if (
    (source.sourceKind === 'gmail') !== Option.isSome(source.historyMonths) ||
    (source.sourceKind === 'protected-stream') !==
      (source.garmin !== undefined || source.replaces?.garminSchema !== undefined) ||
    (source.replaces && (source.replaces.workspaceId !== workspaceId || source.garmin !== undefined))
  ) {
    throw new RequestInvalid({ reason: 'The import settings do not match their source' });
  }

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

  if (
    source.replaces &&
    (source.replaces.sessionId !== source.sessionId || source.replaces.tokenHash !== source.previousTokenHash)
  ) {
    throw new RequestConflict({ reason: 'Review the current exo assignment again' });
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

  if (items.some((source) => source.sourceKind !== items[0].sourceKind)) {
    throw new RequestInvalid({ reason: 'Review one type of exo import at a time' });
  }

  for (const source of items) {
    assertSource(source, workspaceId);
  }
}

async function currentProgram({ items }: ExoManifest) {
  if (!items.some((source) => source.programDigest === null || source.replaces)) {
    return null;
  }

  return await fetchImportProgram(items[0].sourceKind);
}

type ItemInput = {
  readonly input: ReviewInput;
  readonly manifest: ExoManifest;
  readonly source: ExoSource;
  readonly program: Awaited<ReturnType<typeof currentProgram>>;
};

async function reviewItem({ input, manifest, source, program }: ItemInput): Promise<ApprovedSource> {
  const { replaces, sourceId, sourceKind, agentId } = source;
  if (!replaces && source.programDigest !== null) return { ...source, programDigest: source.programDigest };
  if (program === null) {
    throw new RequestConflict({ reason: 'The import program is unavailable for review' });
  }

  const programDigest = `sha256:${program.fingerprint}`;
  if (!replaces) return { ...source, programDigest };

  const garmin = await input.reviewUpdate({
    workspaceId: input.client.workspaceId,
    principalId: input.principalId,
    workspace: manifest.exoWorkspaceId,
    batchId: manifest.batchId,
    agentId,
    sourceId,
    sourceKind,
    replaces,
  });
  const settings = garmin ? { garmin: garmin.settings, savedKeyFingerprint: garmin.fingerprint } : {};

  // Identical bytes keep the installed session. A changed program gets a fresh pinned mount.
  if (source.programDigest === programDigest) return { ...source, programDigest, ...settings };
  return {
    ...source,
    programDigest,
    ...settings,
    workspaceId: null,
    sessionId: null,
    grantId: null,
    previousTokenHash: null,
  };
}

// Completing one source must not invalidate approval of the remaining sources.
function approvalFields(source: ApprovedSource) {
  return [
    source.sourceId,
    source.agentId,
    source.sourceKind,
    source.label,
    Option.getOrNull(source.historyMonths),
    source.workspaceId,
    source.sessionId,
    source.grantId,
    source.previousTokenHash,
    source.programDigest,
    source.replaces,
    source.savedKeyFingerprint,
    ...approvalSettings(source),
  ];
}

function approvalSettings({ garmin }: ApprovedSource) {
  if (garmin === undefined) {
    return [];
  }

  return [garmin.schema, garmin.fromDate, garmin.timeZone, garmin.ownerId];
}

export async function reviewImports(input: ReviewInput) {
  const { client, principalId, sessionId } = input;
  const manifest = await readManifest(client);

  assertManifest(manifest, client);

  const program = await currentProgram(manifest);
  const items = await Promise.all(
    Array.map(manifest.items, (source) => reviewItem({ input, manifest, source, program })),
  );
  if (!Array.isArrayNonEmpty(items)) throw new RequestInvalid({ reason: 'Select a sync to review' });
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
  const digest = `sha256:${await sha256Hex(new TextEncoder().encode(claim))}`;

  return { client, principalId, batchId, exoWorkspaceId, items, expiresAt: manifest.expiresAt, digest, program };
}

export type Review = Awaited<ReturnType<typeof reviewImports>>;

export function publicReview({ digest, exoWorkspaceId, items, expiresAt }: Review) {
  return Schema.encodeSync(catalog.reviewExoImports.output)({
    digest,
    workspace: exoWorkspaceId,
    grantDays: EXO_WAKE_LONG_GRANT_DAYS,
    expiresAt,
    items: Array.map(items, publicItem),
  });
}

function publicItem(source: ApprovedSource) {
  const summary = {
    name: source.label,
    sourceId: source.sourceId,
    agentId: source.agentId,
    programDigest: source.programDigest,
    sourceKind: source.sourceKind,
    historyMonths: source.historyMonths,
    isRenewal: source.grantId !== null,
    ...(source.replaces && source.grantId === null && { replacesWorkId: source.replaces.workId }),
    isInstalled: source.isInstalled,
  };

  if (source.garmin === undefined) {
    return summary;
  }

  return { ...summary, garmin: source.garmin };
}
