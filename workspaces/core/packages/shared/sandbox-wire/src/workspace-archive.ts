import { RecordId, wireStruct } from '@mechane/records';
import { Option, Schema } from 'effect';
import { CheckpointSaveMode } from './environment-state.ts';
import type { CheckpointSave } from './environment-state.ts';
import type { WorkspaceArchiveSegment } from './internal-maintenance.ts';
import { SandboxArchive, WorkspaceArchiveBaseline } from './internal-maintenance.ts';

/** The immutable generation document published after every archive part exists. */
export const WorkspaceManifest = Schema.Struct({
  generation: RecordId,
  parent: Schema.OptionFromNullOr(RecordId),
  archive: Schema.toType(SandboxArchive),
});

export type WorkspaceManifest = typeof WorkspaceManifest.Type;

const WORKSPACE_PART_DIGITS = 6;
type RestorePart = { readonly part: number };

export function workspacePartName({ part }: RestorePart): string {
  return part.toString().padStart(WORKSPACE_PART_DIGITS, '0');
}

/** A snapshot resumes writers after copying; a drain keeps them frozen until machine shutdown. */
export const ArchiveMode = { Snapshot: 'snapshot', InstalledTool: 'installed-tool', Drain: 'drain' } as const;

export type ArchiveMode = (typeof ArchiveMode)[keyof typeof ArchiveMode];

/** Declares the writer lifetime for a new immutable home archive. */
export const WorkspaceArchiveRequest = wireStruct({
  fields: {
    mode: Schema.Enum(ArchiveMode),
    incremental: Schema.OptionFromOptionalKey(
      Schema.Struct({ baseline: Schema.OptionFromOptionalKey(WorkspaceArchiveBaseline) }),
    ),
  },
});

export type WorkspaceArchiveRequest = typeof WorkspaceArchiveRequest.Type;

type ArchiveInput = { readonly archive: SandboxArchive };

/** The segment written under the checkpoint's own generation. */
export function checkpointArchiveSegment({ archive }: ArchiveInput): WorkspaceArchiveSegment {
  if ('differential' in archive) {
    return archive.differential;
  }

  return archive;
}

type GenerationArchive = ArchiveInput & { readonly generation: RecordId };

type RestorePartInput = RestorePart & { readonly snapshot: WorkspaceManifest };

/** Restore transfers concatenate the baseline and differential without moving either stored segment. */
export function workspaceRestorePart({ snapshot, part }: RestorePartInput): RestorePartInput {
  const { archive } = snapshot;

  if (!('baseline' in archive)) {
    return { snapshot, part };
  }

  const { baseline } = archive;

  if (part < baseline.parts) {
    const source = { generation: baseline.generation, parent: Option.none(), archive: baseline };

    return { snapshot: source, part };
  }

  return { snapshot, part: part - baseline.parts };
}

/** Every cumulative change names the immutable full archive it must be applied to. */
export function fullWorkspaceBaseline({ archive, generation }: GenerationArchive): WorkspaceArchiveBaseline {
  if ('baseline' in archive) {
    return archive.baseline;
  }

  return { generation, ...archive };
}

/** Reports just the new segment written by this save, independent of the bytes needed for restoration. */
export function checkpointSaveSummary({ archive }: ArchiveInput): CheckpointSave {
  const { bytes, parts } = checkpointArchiveSegment({ archive });

  if ('baseline' in archive) {
    return {
      mode: CheckpointSaveMode.Differential,
      bytes,
      parts,
      baselineGeneration: Option.some(archive.baseline.generation),
    };
  }

  return { mode: CheckpointSaveMode.Full, bytes, parts, baselineGeneration: Option.none() };
}

/** Transfer progress spans the baseline first and then the checkpoint's segment. */
export function workspaceRestoreSize({ archive }: ArchiveInput): Pick<WorkspaceArchiveSegment, 'parts' | 'bytes'> {
  if ('baseline' in archive) {
    return {
      parts: archive.baseline.parts + archive.differential.parts,
      bytes: archive.baseline.bytes + archive.differential.bytes,
    };
  }

  return { parts: archive.parts, bytes: archive.bytes };
}

type BaselineComparison = { readonly expected: WorkspaceArchiveBaseline; readonly observed: WorkspaceArchiveBaseline };

export function sameWorkspaceBaseline({ expected, observed }: BaselineComparison): boolean {
  const matchesIdentity = expected.generation === observed.generation && expected.sha256 === observed.sha256;

  return matchesIdentity && expected.parts === observed.parts && expected.bytes === observed.bytes;
}
