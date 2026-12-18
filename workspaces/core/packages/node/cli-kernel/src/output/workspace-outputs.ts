import {
  Allowance,
  HeldWorkCancellation,
  Workspace,
  WorkspaceDispatch,
  WorkspaceList,
  WorkspaceMember,
  WorkspaceMemberList,
  WorkspaceMemberRemoval,
  WorkspacePolicy,
} from '@mechane/protocol';

/** Workspace commands expose runtime metadata. */
export const WORKSPACE_OUTPUTS = {
  'workspace list': WorkspaceList,
  'workspace create': Workspace,
  'workspace members': WorkspaceMemberList,
  'workspace dispatch show': WorkspaceDispatch,
  'workspace dispatch hold': WorkspaceDispatch,
  'workspace dispatch recover': WorkspaceDispatch,
  'workspace dispatch inspect-held': HeldWorkCancellation,
  'workspace dispatch cancel-held': HeldWorkCancellation,
  'workspace dispatch finish-recovery': WorkspaceDispatch,
  'workspace dispatch resume': WorkspaceDispatch,
  'workspace member set': WorkspaceMember,
  'workspace member remove': WorkspaceMemberRemoval,
  'allowance show': Allowance,
  'workspace policy show': WorkspacePolicy,
  'workspace policy set': WorkspacePolicy,
} as const;
