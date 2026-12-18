import {
  DispatchRecoveryRequest,
  HeldWorkCancellation,
  HeldWorkTarget,
  MembershipRole,
  NoFields,
} from '@mechane/protocol';
import { ManagedSessionId, PrincipalId, RecordName, renamedWireStruct, WorkspaceId } from '@mechane/records';
import { Schema } from 'effect';
import { CommandShape, FlagKind } from '../../constants.ts';
import type { CommandDeclaration } from '../../types.ts';

const PRINCIPAL_ARGUMENT = {
  name: 'principal-id',
  summary: 'the principal UUID printed by mechane auth status',
} as const;

const OptionalWorkspaceId = Schema.optionalKey(WorkspaceId);
const MemberRole = Schema.Enum(MembershipRole);
const recoveryFields = DispatchRecoveryRequest.to.fields;
const targetFields = HeldWorkTarget.to.fields;
const Revision = Schema.fromJsonString(recoveryFields.revision);
const revision = { kind: FlagKind.Text, summary: 'the current revision from workspace dispatch show' } as const;
const HoldInput = renamedWireStruct({
  fields: { allowedSessionId: Schema.optionalKey(ManagedSessionId), revision: Schema.optionalKey(Revision) },
  renames: { allowedSessionId: 'allow-session' },
}).check(
  Schema.makeFilter((input) => !Object.hasOwn(input, 'allowedSessionId') || Object.hasOwn(input, 'revision'), {
    expected: 'a current --revision with --allow-session',
  }),
);
const reviewedDispatch = {
  shape: CommandShape.Document,
  arguments: [],
  flags: { revision },
  input: Schema.Struct({ revision: Revision }),
} as const;

/** Shared-workspace administration targets existing principals with explicit roles. */
export const WORKSPACE_COMMANDS = {
  'workspace create': {
    summary: 'create a shared workspace as an installation administrator',
    shape: CommandShape.Document,
    operations: ['createWorkspace'],
    flags: {
      'name': { kind: FlagKind.Text, summary: 'the shared workspace name' },
      'workspace-id': { kind: FlagKind.Text, summary: 'reuse the printed workspace UUID to retry the same creation' },
    },
    arguments: [],
    input: renamedWireStruct({
      fields: {
        /** Absent generates a new UUID that the CLI prints before sending. */
        id: OptionalWorkspaceId,
        name: RecordName,
      },
      renames: { id: 'workspace-id' },
    }),
  },
  'workspace list': {
    summary: 'list the workspaces you belong to, with your role and each daily model allowance',
    shape: CommandShape.Document,
    operations: ['listWorkspaces'],
    flags: {},
    arguments: [],
    input: NoFields,
  },
  'workspace members': {
    summary: 'list the selected workspace members as an owner',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'listWorkspaceMembers'],
    flags: {},
    arguments: [],
    input: NoFields,
  },
  'workspace dispatch show': {
    summary: 'show the installed session hold, recovery scope and current revision as a workspace owner',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'showWorkspaceDispatch'],
    flags: {},
    arguments: [],
    input: NoFields,
  },
  'workspace dispatch hold': {
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'setWorkspaceDispatch'],
    arguments: [],
    summary: 'pause installed session starts and tool calls, including MCP, and preserve any recovery boundary',
    flags: {
      'allow-session': {
        kind: FlagKind.Text,
        summary: 'allow only this installed session outside recovery, with --revision',
      },
      revision,
    },
    input: HoldInput,
  },
  'workspace dispatch recover': {
    shape: CommandShape.Document,
    arguments: [],
    summary: 'under a full hold, admit only fresh installed sessions from the selected issuer and agents',
    operations: ['listWorkspaces', 'recoverWorkspaceDispatch'],
    flags: {
      revision,
      'trusted-issuer': { kind: FlagKind.Text, summary: 'the exact configured HTTPS OpenID Connect issuer URL' },
      'agent-ids': { kind: FlagKind.Text, summary: 'a nonempty JSON array of distinct Managed Agent IDs' },
    },
    input: renamedWireStruct({
      fields: {
        revision: Revision,
        trustedIssuer: recoveryFields.trustedIssuer,
        agentIds: Schema.fromJsonString(recoveryFields.agentIds),
      },
      renames: { trustedIssuer: 'trusted-issuer', agentIds: 'agent-ids' },
    }),
  },
  'workspace dispatch inspect-held': {
    shape: CommandShape.Document,
    arguments: [],
    summary: 'review the pending tool call and event IDs for one held session before cancellation',
    operations: ['listWorkspaces', 'inspectHeldWork'],
    flags: {
      revision,
      'session-id': { kind: FlagKind.Text, summary: 'the reviewed pending session ID' },
      'work-id': { kind: FlagKind.Text, summary: 'the unstarted assignment ID for that session' },
      'lease-id': { kind: FlagKind.Text, summary: 'required for an expired start, omitted for queued work' },
    },
    input: renamedWireStruct({
      fields: {
        revision: Revision,
        sessionId: targetFields.sessionId,
        workId: targetFields.workId,
        leaseId: Schema.OptionFromOptionalKey(targetFields.leaseId.to.value),
      },
      renames: { sessionId: 'session-id', workId: 'work-id', leaseId: 'lease-id' },
    }),
  },
  'workspace dispatch cancel-held': {
    shape: CommandShape.Document,
    arguments: [],
    summary: 'end the reviewed session and cancel its unstarted work while preserving history',
    operations: ['listWorkspaces', 'cancelHeldWork'],
    flags: { review: { kind: FlagKind.Text, summary: 'the complete result object from inspect-held --output json' } },
    input: Schema.Struct({ review: Schema.fromJsonString(HeldWorkCancellation) }),
  },
  'workspace dispatch finish-recovery': {
    ...reviewedDispatch,
    summary: 'after reconciliation, permanently remove the paused recovery boundary and keep the full hold',
    operations: ['listWorkspaces', 'finishWorkspaceDispatchRecovery'],
  },
  'workspace dispatch resume': {
    ...reviewedDispatch,
    summary: 'outside recovery, clear the hold and allow all eligible sessions, including older pending calls',
    operations: ['listWorkspaces', 'setWorkspaceDispatch'],
  },
  'workspace member set': {
    summary: 'add an existing principal or change their role in a shared workspace as an owner',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'setWorkspaceMember'],
    flags: { role: { kind: FlagKind.Text, summary: 'owner or member' } },
    arguments: [PRINCIPAL_ARGUMENT],
    input: renamedWireStruct({
      fields: { principalId: PrincipalId, role: MemberRole },
      renames: { principalId: 'principal-id' },
    }),
  },
  'workspace member remove': {
    summary: 'remove a principal from a shared workspace as an owner, keeping at least one owner',
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'removeWorkspaceMember'],
    flags: {},
    arguments: [PRINCIPAL_ARGUMENT],
    input: renamedWireStruct({ fields: { principalId: PrincipalId }, renames: { principalId: 'principal-id' } }),
  },
  'allowance show': {
    summary: "show your workspace's daily model allowance and what the current UTC day has committed of it",
    shape: CommandShape.Document,
    operations: ['listWorkspaces', 'showAllowance'],
    flags: {},
    arguments: [],
    input: NoFields,
  },
} as const satisfies Readonly<Record<string, CommandDeclaration>>;
