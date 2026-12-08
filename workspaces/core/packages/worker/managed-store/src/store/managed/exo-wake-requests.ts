import type { StoreContext } from '@mechane/authority-store';
import { ExoWakeRequestStatus, KeyUnrecognized, RequestConflict, RequestInvalid } from '@mechane/protocol';
import { insertWakeGrant, lockWakeOwnerSession } from './exo-wake-grant.ts';
import type { WakeOwnerTarget } from './exo-wake-grant.ts';

const PENDING_WAKE_REQUEST_MAX_ROWS = 20;
type Target = WakeOwnerTarget & { readonly requestId: string };
type Creation = Target & { readonly tokenHash: string; readonly keyId: string };
type CreationRow = { readonly request_id: string; readonly expires_at: string };

type Receipt = CreationRow & {
  readonly agent_id: string;
  readonly status: (typeof ExoWakeRequestStatus)[keyof typeof ExoWakeRequestStatus];
};

type ApprovalRow = Omit<Receipt, 'agent_id'> & { readonly token_hash: string };

function unavailable() {
  return new RequestInvalid({ reason: 'The wake approval request is unavailable' });
}

function issued(row: CreationRow, agentId: string) {
  return { request_id: row.request_id, agent_id: agentId, expires_at: new Date(row.expires_at).toISOString() };
}

export function createExoWakeRequestStore(context: StoreContext) {
  return {
    create: (input: Creation) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        const login = await transaction.client.query(
          `SELECT id FROM mechane.api_keys WHERE id=$1 AND principal_id=$2 AND purpose='login'
           AND revoked_at IS NULL AND expires_at>clock_timestamp() FOR SHARE`,
          [input.keyId, input.principalId],
        );

        if (login.rows.length === 0) {
          throw new KeyUnrecognized({});
        }

        const issuer = [input.workspaceId, input.principalId];

        await transaction.client.query(
          `DELETE FROM mechane.exo_wake_requests WHERE workspace_id=$1 AND issuer_id=$2
           AND approved_at IS NULL AND expires_at<=clock_timestamp()-interval '1 day'`,
          issuer,
        );

        const target = [...issuer, input.sessionId, input.tokenHash];

        const prior = await transaction.client.query<CreationRow>(
          `SELECT id AS request_id,expires_at::text FROM mechane.exo_wake_requests
           WHERE workspace_id=$1 AND issuer_id=$2 AND session_id=$3 AND token_hash=$4`,
          target,
        );

        const existing = prior.rows[0];

        if (existing !== undefined) {
          return issued(existing, session.agent_id);
        }

        const pending = await transaction.client.query(
          `SELECT 1 FROM mechane.exo_wake_requests r JOIN mechane.api_keys k ON k.id=r.login_key_id
           WHERE r.workspace_id=$1 AND r.issuer_id=$2 AND r.approved_at IS NULL AND r.expires_at>clock_timestamp()
           AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp() LIMIT $3`,
          [...issuer, PENDING_WAKE_REQUEST_MAX_ROWS],
        );

        if (pending.rows.length >= PENDING_WAKE_REQUEST_MAX_ROWS) {
          throw new RequestConflict({
            reason: 'Approve or let an existing wake request expire before starting another',
          });
        }

        const created = await transaction.client.query<CreationRow>(
          `INSERT INTO mechane.exo_wake_requests (workspace_id,issuer_id,session_id,token_hash,id,login_key_id)
           VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id AS request_id,expires_at::text`,
          [...target, input.requestId, input.keyId],
        );

        const row = created.rows[0];

        if (row === undefined) {
          throw new RequestConflict({ reason: 'The exo wake approval request was not created' });
        }

        return issued(row, session.agent_id);
      }),
    read: async (input: Target) => {
      const result = await context.client.query<Receipt>(
        `SELECT r.id AS request_id,s.agent_id,r.expires_at::text,
           CASE WHEN r.approved_at IS NOT NULL THEN 'approved'
             WHEN r.expires_at<=clock_timestamp() OR k.revoked_at IS NOT NULL OR k.expires_at<=clock_timestamp()
             THEN 'expired' ELSE 'pending' END AS status
         FROM mechane.exo_wake_requests r
         JOIN mechane.api_keys k ON k.id=r.login_key_id
         JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
         JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(r.workspace_id,r.issuer_id)
         JOIN mechane.workspaces w ON w.id=r.workspace_id
         WHERE r.workspace_id=$1 AND r.issuer_id=$2 AND r.session_id=$3 AND r.id=$4 AND m.role='owner'
           AND s.archived_at IS NULL AND s.status<>'terminated' AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)`,
        [input.workspaceId, input.principalId, input.sessionId, input.requestId],
      );

      const row = result.rows[0];

      if (row === undefined) {
        throw unavailable();
      }

      return { ...issued(row, row.agent_id), status: row.status };
    },
    approve: (input: Target) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        const result = await transaction.client.query<ApprovalRow>(
          `SELECT r.id AS request_id,r.token_hash,r.expires_at::text,
             CASE WHEN r.approved_at IS NOT NULL THEN 'approved'
               WHEN r.expires_at<=clock_timestamp() OR k.revoked_at IS NOT NULL OR k.expires_at<=clock_timestamp()
               THEN 'expired' ELSE 'pending' END AS status
           FROM mechane.exo_wake_requests r JOIN mechane.api_keys k ON k.id=r.login_key_id
           WHERE r.workspace_id=$1 AND r.issuer_id=$2 AND r.session_id=$3 AND r.id=$4 FOR UPDATE OF r FOR SHARE OF k`,
          [input.workspaceId, input.principalId, input.sessionId, input.requestId],
        );

        const row = result.rows[0];

        if (row === undefined) {
          throw unavailable();
        }

        const receipt = issued(row, session.agent_id);

        if (row.status !== ExoWakeRequestStatus.Pending) {
          return { ...receipt, status: row.status };
        }

        const approved = await transaction.client.query(
          `UPDATE mechane.exo_wake_requests r SET approved_at=clock_timestamp() FROM mechane.api_keys k
           WHERE r.id=$1 AND r.login_key_id=k.id AND r.expires_at>clock_timestamp()
           AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp() RETURNING r.id`,
          [input.requestId],
        );

        if (approved.rows.length === 0) {
          return { ...receipt, status: ExoWakeRequestStatus.Expired };
        }

        await insertWakeGrant(transaction, { ...input, grantId: input.requestId, tokenHash: row.token_hash });

        return { ...receipt, status: ExoWakeRequestStatus.Approved };
      }),
  };
}
