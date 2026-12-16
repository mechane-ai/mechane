export const CheckpointFailureClass = {
  Permission: 'permission',
  Unreadable: 'unreadable',
  StagingDisk: 'staging_disk',
  TarLimit: 'tar_limit',
  GzipLimit: 'gzip_limit',
  WriterFreeze: 'writer_freeze',
  GenerationConflict: 'generation_conflict',
  GuestRefusal: 'guest_refusal',
  Transport: 'transport',
  Upload: 'upload',
  Manifest: 'manifest',
  Timeout: 'timeout',
  Unknown: 'unknown',
} as const;

export type CheckpointFailureClass = (typeof CheckpointFailureClass)[keyof typeof CheckpointFailureClass];

export const WorkspaceTransferPhase = {
  Request: 'request',
  ResponseBody: 'response_body',
  Archive: 'archive',
  Parts: 'part_transfer',
  Manifest: 'manifest',
} as const;

export type WorkspaceTransferPhase = (typeof WorkspaceTransferPhase)[keyof typeof WorkspaceTransferPhase];
