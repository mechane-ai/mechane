import {
  PersonalWorkspaceProtected,
  PrincipalNotFound,
  RequestInvalid,
  WorkspaceLastOwner,
  WorkspaceMemberNotFound,
  WorkspaceNotFound,
  WorkspaceOwnerRequired,
} from '@mechane/protocol';
import { PrincipalId, WorkspaceId } from '@mechane/records';
import type { StoreContext } from '../../context.ts';
import { lockWorkspace } from '../../scope-locks.ts';
import type { WorkspaceActor } from './types.ts';

type WorkspaceAuthority = { readonly role: 'owner' | 'member'; readonly personal_owner_id: string | null };
type AuthorityInput = WorkspaceActor & { readonly context: StoreContext; readonly isOwnerRequired: boolean };

export async function lockWorkspaceAuthority({
  context,
  workspaceId,
  principalId,
  isOwnerRequired,
}: AuthorityInput): Promise<WorkspaceAuthority> {
  await lockWorkspace({ client: context.client, workspaceId });

  const result = await context.client.query<WorkspaceAuthority>(
    `SELECT membership.role, workspace.personal_owner_id
     FROM mechane.workspaces workspace
     JOIN mechane.memberships membership ON membership.workspace_id = workspace.id
     WHERE workspace.id = $1 AND membership.principal_id = $2
     FOR UPDATE OF membership`,
    [workspaceId, principalId],
  );

  const authority = result.rows[0];

  if (authority === undefined) {
    throw new WorkspaceNotFound({ workspaceId: WorkspaceId.make(workspaceId) });
  }

  if (isOwnerRequired && authority.role !== 'owner') {
    throw new WorkspaceOwnerRequired({ workspaceId: WorkspaceId.make(workspaceId) });
  }

  return authority;
}

export type MemberChange = WorkspaceActor & {
  readonly memberPrincipalId: string;
  readonly role: 'owner' | 'member' | null;
};
type AuthorizeMemberChangeInput = { readonly transaction: StoreContext; readonly change: MemberChange };

export async function authorizeMemberChange({ transaction, change }: AuthorizeMemberChangeInput) {
  const authority = await lockWorkspaceAuthority({ context: transaction, ...change, isOwnerRequired: true });

  if (authority.personal_owner_id !== null) {
    throw new PersonalWorkspaceProtected({ workspaceId: WorkspaceId.make(change.workspaceId) });
  }

  const principal = await transaction.client.query<{ readonly service_workspace_id: string | null }>(
    `SELECT service.workspace_id AS service_workspace_id FROM mechane.principals principal
     LEFT JOIN mechane.workspace_service_principals service ON service.principal_id=principal.id WHERE principal.id=$1`,
    [change.memberPrincipalId],
  );

  const target = principal.rows[0];

  if (target === undefined) {
    throw new PrincipalNotFound({ principalId: PrincipalId.make(change.memberPrincipalId) });
  }

  const isServicePrincipal = target.service_workspace_id !== null;

  if (isServicePrincipal && (target.service_workspace_id !== change.workspaceId || change.role === 'owner')) {
    throw new RequestInvalid({ reason: 'A service principal can only be a member of its issuing workspace' });
  }

  const current = await transaction.client.query<{ readonly role: 'owner' | 'member' }>(
    'SELECT role FROM mechane.memberships WHERE workspace_id = $1 AND principal_id = $2',
    [change.workspaceId, change.memberPrincipalId],
  );

  if (current.rows.length === 0 && change.role === null) {
    throw new WorkspaceMemberNotFound({ principalId: PrincipalId.make(change.memberPrincipalId) });
  }

  if (current.rows[0]?.role === 'owner' && change.role !== 'owner') {
    const owners = await transaction.client.query(
      'SELECT principal_id FROM mechane.memberships WHERE workspace_id = $1 AND role = $2',
      [change.workspaceId, 'owner'],
    );

    if (owners.rows.length === 1) {
      throw new WorkspaceLastOwner({ workspaceId: WorkspaceId.make(change.workspaceId) });
    }
  }

  return { isServicePrincipal };
}

type CredentialReferencesInput = {
  readonly context: StoreContext;
  readonly workspaceId: string;
  readonly references: ReadonlyArray<string>;
};

export async function requireCredentialReferences({
  context,
  workspaceId,
  references,
}: CredentialReferencesInput): Promise<void> {
  const result = await context.client.query<{ readonly reference: string }>(
    'SELECT reference FROM mechane.credentials WHERE workspace_id = $1 AND reference = ANY($2::text[]) FOR SHARE',
    [workspaceId, references],
  );

  const present = new Set(result.rows.map((row) => row.reference));
  const missing = references.filter((reference) => !present.has(reference));

  if (missing.length > 0) {
    throw new RequestInvalid({ reason: 'configuration references a credential that is not present in this workspace' });
  }
}
