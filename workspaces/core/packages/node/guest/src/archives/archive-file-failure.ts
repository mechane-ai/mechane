import type { RecordId } from '@mechane/records';
import { CheckpointFailureClass, WorkspaceStep } from '@mechane/sandbox-wire';
import type { GuestWorkspaceFailure } from '@mechane/sandbox-wire';
import { Schema } from 'effect';
import { WorkspaceFailed } from '../errors.ts';

type FileFailureInput = { readonly generation: RecordId; readonly cause: unknown };
const FileError = Schema.Struct({ code: Schema.String });
const PERMISSIONS: ReadonlySet<string> = new Set(['EACCES', 'EPERM']);
const STORAGE: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT', 'EROFS', 'EFBIG']);
const UNREADABLE: ReadonlySet<string> = new Set(['ENOENT', 'EIO', 'ENOTDIR', 'ELOOP', 'ESTALE']);

type ArchiveFailure = Pick<WorkspaceFailed, 'generation' | 'step' | 'reason' | 'evidence'>;

export function archiveFileFailure({ generation, cause }: FileFailureInput): ArchiveFailure {
  if (Schema.is(WorkspaceFailed)(cause)) {
    return cause;
  }

  const failureClass = archiveFileClass({ cause });

  return { generation, step: WorkspaceStep.Archive, reason: failureClass, evidence: { failureClass } };
}

function archiveFileClass({ cause }: Pick<FileFailureInput, 'cause'>): GuestWorkspaceFailure['failureClass'] {
  if (!Schema.is(FileError)(cause)) {
    return CheckpointFailureClass.GuestRefusal;
  }

  if (PERMISSIONS.has(cause.code)) {
    return CheckpointFailureClass.Permission;
  }

  if (STORAGE.has(cause.code)) {
    return CheckpointFailureClass.StagingDisk;
  }

  if (UNREADABLE.has(cause.code)) {
    return CheckpointFailureClass.Unreadable;
  }

  return CheckpointFailureClass.GuestRefusal;
}
