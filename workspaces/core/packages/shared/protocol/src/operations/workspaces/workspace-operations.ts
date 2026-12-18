import { createWorkspace } from './create-workspace.ts';
import {
  cancelHeldWork,
  finishWorkspaceDispatchRecovery,
  inspectHeldWork,
  recoverWorkspaceDispatch,
  setWorkspaceDispatch,
  showWorkspaceDispatch,
} from './dispatch.ts';
import { listWorkspaceMembers } from './list-workspace-members.ts';
import { listWorkspaces } from './list-workspaces.ts';
import { removeWorkspaceMember } from './remove-workspace-member.ts';
import { setWorkspaceMember } from './set-workspace-member.ts';
import { setWorkspacePolicy } from './set-workspace-policy.ts';
import { showAllowance } from './show-allowance.ts';
import { showWorkspacePolicy } from './show-workspace-policy.ts';

/** Workspace membership listings and shared spending allowance. */
export const WORKSPACE_OPERATIONS = {
  listWorkspaces,
  showAllowance,
  createWorkspace,
  listWorkspaceMembers,
  setWorkspaceMember,
  removeWorkspaceMember,
  showWorkspaceDispatch,
  setWorkspaceDispatch,
  recoverWorkspaceDispatch,
  inspectHeldWork,
  cancelHeldWork,
  finishWorkspaceDispatchRecovery,
  showWorkspacePolicy,
  setWorkspacePolicy,
} as const;
