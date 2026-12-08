import { lockWorkspaceAuthority } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { KeyUnrecognized, RequestConflict, RequestInvalid } from '@mechane/protocol';
import { findSession } from './session-records.ts';

const ACTIVE_WAKE_GRANT_MAX_ROWS = 20;

type SessionTarget = { readonly workspaceId: string; readonly sessionId: string };
type OwnerTarget = SessionTarget & WorkspaceActor;
type GrantIssue = OwnerTarget & { readonly grantId: string; readonly tokenHash: string };
type GrantRevocation = OwnerTarget & { readonly grantId: string };
type WakeInput = SessionTarget & { readonly tokenHash: string; readonly occurrenceId: string; readonly runId: string };
type Admission = SessionTarget & { readonly agentId: string; readonly grantId: string; readonly occurrenceId: string };
type Occurrence = { readonly grant_id: string; readonly work_run_id: string; readonly is_admitted: boolean };

async function lockWakeWorkspace(context: StoreContext, workspaceId: string) {
  // Provider budget admission takes the workspace before locking the same session.
  await context.client.query('SELECT id FROM mechane.workspaces WHERE id=$1 FOR SHARE', [workspaceId]);
}

export function createExoWakeStore(context: StoreContext) {
  return {
    list: (input: OwnerTarget) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query<{ readonly grant_id: string; readonly expires_at: string }>(
          `SELECT g.id AS grant_id,g.expires_at::text FROM mechane.exo_wake_grants g
           WHERE g.workspace_id=$1 AND g.session_id=$2 AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
           ORDER BY g.expires_at DESC,g.id`,
          [input.workspaceId, input.sessionId],
        );

        return result.rows.map((row) => ({ ...row, expires_at: new Date(row.expires_at).toISOString() }));
      }),
    issue: (input: GrantIssue) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const scope = { workspaceId: input.workspaceId, principalId: input.principalId, isAdmin: true };
        const session = await findSession(transaction, { id: input.sessionId, scope }, true);

        if (session === undefined || session.archived_at !== null || session.status === 'terminated') {
          throw new RequestInvalid({ reason: 'Choose a live managed session' });
        }

        const existing = await transaction.client.query(
          `SELECT 1 FROM mechane.exo_wake_grants g WHERE g.workspace_id=$1 AND g.session_id=$2
           AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() LIMIT $3`,
          [input.workspaceId, input.sessionId, ACTIVE_WAKE_GRANT_MAX_ROWS],
        );

        if (existing.rows.length >= ACTIVE_WAKE_GRANT_MAX_ROWS) {
          throw new RequestConflict({ reason: 'Revoke an existing exo wake credential before issuing another' });
        }

        const result = await transaction.client.query<{ readonly expires_at: string }>(
          `INSERT INTO mechane.exo_wake_grants (workspace_id,id,session_id,issuer_id,token_hash)
           VALUES($1,$2,$3,$4,$5) RETURNING expires_at::text`,
          [input.workspaceId, input.grantId, session.id, input.principalId, input.tokenHash],
        );

        const row = result.rows[0];

        if (row === undefined) {
          throw new RequestConflict({ reason: 'The exo wake credential was not created' });
        }

        return new Date(row.expires_at).toISOString();
      }),
    revoke: (input: GrantRevocation) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query(
          `UPDATE mechane.exo_wake_grants SET revoked_at=coalesce(revoked_at,clock_timestamp())
           WHERE workspace_id=$1 AND id=$2 AND session_id=$3 RETURNING id`,
          [input.workspaceId, input.grantId, input.sessionId],
        );

        return result.rows.length > 0;
      }),
    reserve: (input: WakeInput) =>
      context.atomic(async (transaction) => {
        await lockWakeWorkspace(transaction, input.workspaceId);

        const result = await transaction.client.query<{ readonly id: string; readonly issuer_id: string }>(
          `SELECT g.id,g.issuer_id FROM mechane.exo_wake_grants g
           JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(g.workspace_id,g.session_id)
           JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
           JOIN mechane.workspaces w ON w.id=g.workspace_id
           WHERE g.workspace_id=$1 AND g.session_id=$2 AND g.token_hash=$3
           AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND m.role='owner' AND s.archived_at IS NULL AND s.status<>'terminated'
           AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF g,s,m`,
          [input.workspaceId, input.sessionId, input.tokenHash],
        );

        const grant = result.rows[0];

        if (grant === undefined) {
          throw new KeyUnrecognized({});
        }

        const key = [input.occurrenceId, grant.id, input.runId];

        await transaction.client.query(
          `INSERT INTO mechane.exo_wake_occurrences (id,grant_id,work_run_id)
           VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
          key,
        );

        const occurred = await transaction.client.query<Occurrence>(
          `SELECT grant_id,work_run_id,admitted_at IS NOT NULL AS is_admitted
           FROM mechane.exo_wake_occurrences WHERE id=$1`,
          [input.occurrenceId],
        );

        const occurrence = occurred.rows[0];

        if (occurrence === undefined || occurrence.grant_id !== grant.id || occurrence.work_run_id !== input.runId) {
          throw new RequestConflict({ reason: 'The wake occurrence conflicts with existing work' });
        }

        const scope = { workspaceId: input.workspaceId, principalId: grant.issuer_id, isAdmin: true };

        return { scope, grantId: grant.id, sessionId: input.sessionId, isAdmitted: occurrence.is_admitted };
      }),
    withAdmission: <Result>(input: Admission, commit: () => Promise<Result>) =>
      context.atomic(async (transaction) => {
        await lockWakeWorkspace(transaction, input.workspaceId);

        const authorization = await transaction.client.query(
          `SELECT o.id FROM mechane.exo_wake_grants g
           JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(g.workspace_id,g.session_id)
           JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
           JOIN mechane.workspaces w ON w.id=g.workspace_id
           JOIN mechane.exo_wake_occurrences o ON o.grant_id=g.id
           WHERE g.workspace_id=$1 AND g.session_id=$2 AND s.agent_id=$3 AND g.id=$4 AND o.id=$5
           AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND m.role='owner' AND s.archived_at IS NULL AND s.status<>'terminated'
           AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF g,s,m,o`,
          [input.workspaceId, input.sessionId, input.agentId, input.grantId, input.occurrenceId],
        );

        if (authorization.rows.length === 0) {
          throw new KeyUnrecognized({});
        }

        return await commit();
      }),
    acknowledge: async (input: Pick<Admission, 'grantId' | 'occurrenceId'>) =>
      await context.client.query(
        `UPDATE mechane.exo_wake_occurrences SET admitted_at=coalesce(admitted_at,clock_timestamp())
         WHERE id=$1 AND grant_id=$2`,
        [input.occurrenceId, input.grantId],
      ),
  };
}
