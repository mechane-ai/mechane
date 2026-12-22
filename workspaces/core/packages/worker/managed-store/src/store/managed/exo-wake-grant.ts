import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { ExoPairPurpose, RequestConflict, WorkspaceSuspended } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { WorkspaceId } from '@mechane/records';
import { lockScheduleSession } from './installed-origin.ts';

export const ACTIVE_WAKE_GRANT_MAX_ROWS = 20;

export type WakeOwnerTarget = WorkspaceActor & { readonly sessionId: string };

export type WakeGrant = WakeOwnerTarget & {
  readonly grantId: string;
  readonly tokenHash: string;
  readonly grantDays: ExoWakeGrantDays;
};

export async function lockWakeOwnerSession(context: StoreContext, input: WakeOwnerTarget) {
  await lockWorkspaceAuthority({ ...input, context, isOwnerRequired: true });

  const workspace = await context.client.query(
    "SELECT id FROM mechane.workspaces WHERE id=$1 AND NOT coalesce((policy->>'isSuspended')::boolean,false)",
    [input.workspaceId],
  );

  if (workspace.rows.length === 0) {
    const workspaceId = WorkspaceId.make(input.workspaceId);

    throw new WorkspaceSuspended({ workspaceId });
  }

  const scope = { workspaceId: input.workspaceId, principalId: input.principalId, isAdmin: true };

  return await lockScheduleSession(context, { scope, sessionId: input.sessionId });
}

type GrantRenewal = WakeGrant & { readonly revision: string | null; readonly requestId: string };

type GrantIdentity = WakeOwnerTarget & { readonly grantId: string };

export async function lockIssuedGrant(context: StoreContext, input: GrantIdentity) {
  const result = await context.client.query<{ readonly revision: string; readonly token_hash: string }>(
    `SELECT coalesce(credential_revision,id) AS revision,token_hash FROM mechane.exo_wake_grants
     WHERE workspace_id=$1 AND session_id=$2 AND issuer_id=$3 AND id=$4 AND pairing_purpose IS NULL AND revoked_at IS NULL FOR UPDATE`,
    [input.workspaceId, input.sessionId, input.principalId, input.grantId],
  );

  return result.rows[0];
}

export async function lockRenewalRevision(context: StoreContext, input: GrantIdentity) {
  const grant = await lockIssuedGrant(context, input);

  if (grant === undefined) {
    throw new RequestConflict({ reason: 'Choose your own unrevoked wake grant for this session' });
  }

  return grant.revision;
}

export async function renewWakeGrant(context: StoreContext, input: GrantRenewal) {
  await requireGrantCapacity(context, input);

  const result = await context.client.query(
    `UPDATE mechane.exo_wake_grants SET credential_revision=$5,token_hash=$6,grant_days=$7,
       expires_at=clock_timestamp()+($7::integer * interval '24 hours')
     WHERE workspace_id=$1 AND session_id=$2 AND issuer_id=$3 AND id=$4
       AND pairing_purpose IS NULL AND revoked_at IS NULL AND coalesce(credential_revision,id)=$8
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_wake_grants WHERE token_hash=$6)
     RETURNING id`,
    [
      input.workspaceId,
      input.sessionId,
      input.principalId,
      input.grantId,
      input.requestId,
      input.tokenHash,
      input.grantDays,
      input.revision,
    ],
  );

  if (result.rows.length === 0) {
    throw new RequestConflict({ reason: 'The wake grant changed or is no longer available for renewal' });
  }
}

async function requireGrantCapacity(context: StoreContext, input: WakeGrant) {
  const existing = await context.client.query(
    `SELECT 1 FROM mechane.exo_wake_grants g WHERE g.workspace_id=$1 AND g.session_id=$2
     AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND g.id<>$4 LIMIT $3`,
    [input.workspaceId, input.sessionId, ACTIVE_WAKE_GRANT_MAX_ROWS, input.grantId],
  );

  if (existing.rows.length >= ACTIVE_WAKE_GRANT_MAX_ROWS) {
    throw new RequestConflict({ reason: 'Revoke an existing exo wake credential before issuing another' });
  }
}

export type PairingScope = { readonly purpose: ExoPairPurpose; readonly program?: string };
export type PairingTicket = { readonly exoWorkspaceId: string; readonly ticketExpiresAt: string };
type Issuance = WakeGrant & { readonly pairing?: PairingScope & PairingTicket };

/** The caller holds the workspace, owner and live session locks through the grant write. */
export async function insertWakeGrant(context: StoreContext, input: Issuance) {
  await requireGrantCapacity(context, input);

  const result = await context.client.query<{ readonly expires_at: string }>(
    `INSERT INTO mechane.exo_wake_grants (workspace_id,id,session_id,issuer_id,token_hash,grant_days,expires_at,
      pairing_purpose,paired_program,sealed_revision,pairing_workspace,pairing_check_at)
     SELECT $1,$2,$3,$4,$5,$6,clock_timestamp()+($6::integer * interval '24 hours'),
       $7,$8,CASE WHEN $9 THEN gen_random_uuid() END,$10,$11
     WHERE $11::timestamptz IS NULL OR $11>clock_timestamp()
     ON CONFLICT DO NOTHING RETURNING expires_at::text`,
    [
      input.workspaceId,
      input.grantId,
      input.sessionId,
      input.principalId,
      input.tokenHash,
      input.grantDays,
      input.pairing?.purpose,
      input.pairing?.program,
      input.pairing?.purpose === ExoPairPurpose.Sealed,
      input.pairing?.exoWorkspaceId,
      input.pairing?.ticketExpiresAt,
    ],
  );

  const row = result.rows[0];

  if (row === undefined) {
    throw new RequestConflict({ reason: 'The exo wake credential was not created' });
  }

  return new Date(row.expires_at).toISOString();
}
