import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid, WorkspaceSuspended } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { WorkspaceId } from '@mechane/records';
import { findSession } from './session-records.ts';

const ACTIVE_WAKE_GRANT_MAX_ROWS = 20;

export type WakeOwnerTarget = WorkspaceActor & { readonly sessionId: string };

type Grant = WakeOwnerTarget & {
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
  const session = await findSession(context, { id: input.sessionId, scope }, true);

  if (session === undefined || session.archived_at !== null || session.status === 'terminated') {
    throw new RequestInvalid({ reason: 'Choose a live managed session' });
  }

  return session;
}

/** The caller holds the workspace, owner and live session locks through the grant write. */
export async function insertWakeGrant(context: StoreContext, input: Grant) {
  const existing = await context.client.query(
    `SELECT 1 FROM mechane.exo_wake_grants g WHERE g.workspace_id=$1 AND g.session_id=$2
     AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() LIMIT $3`,
    [input.workspaceId, input.sessionId, ACTIVE_WAKE_GRANT_MAX_ROWS],
  );

  if (existing.rows.length >= ACTIVE_WAKE_GRANT_MAX_ROWS) {
    throw new RequestConflict({ reason: 'Revoke an existing exo wake credential before issuing another' });
  }

  const result = await context.client.query<{ readonly expires_at: string }>(
    `INSERT INTO mechane.exo_wake_grants (workspace_id,id,session_id,issuer_id,token_hash,grant_days,expires_at)
     VALUES($1,$2,$3,$4,$5,$6,clock_timestamp()+($6::integer * interval '24 hours'))
     ON CONFLICT DO NOTHING RETURNING expires_at::text`,
    [input.workspaceId, input.grantId, input.sessionId, input.principalId, input.tokenHash, input.grantDays],
  );

  const row = result.rows[0];

  if (row === undefined) {
    throw new RequestConflict({ reason: 'The exo wake credential was not created' });
  }

  return new Date(row.expires_at).toISOString();
}
