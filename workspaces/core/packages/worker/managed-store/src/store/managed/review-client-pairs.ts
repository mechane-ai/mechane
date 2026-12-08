import { recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, RequestConflict, RequestInvalid, REVIEW_CLIENT_PAIR_DAYS } from '@mechane/protocol';
import { lockWakeOwnerSession } from './exo-wake-grant.ts';
import type { WakeOwnerTarget } from './exo-wake-grant.ts';
import { lockWakeApprovalLogin, verifyWakeApprovalLoginWindow } from './wake-approval-login.ts';

const PAIR_MAX_ROWS = 12;
type Scope = Pick<WakeOwnerTarget, 'workspaceId' | 'sessionId'>;
type PairTarget = WakeOwnerTarget & { readonly pairId: string };

type PairCreation = PairTarget & {
  readonly keyId: string;
  readonly tokenHash: string;
  readonly userCode: string;
  readonly handleNonce: string;
};

type SecretTarget = Scope & { readonly tokenHash: string };
type PairStatus = 'pending' | 'paired' | 'revoked' | 'expired';
type PairResult = { readonly status: PairStatus; readonly expires_at: string; readonly user_code: string };

export type ReviewPair = {
  readonly id: string;
  readonly principal_id: string;
  readonly handle_nonce: string;
  readonly expires_at: string;
};

const projection = `expires_at::text,user_code,
  CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN expires_at<=clock_timestamp() THEN 'expired'
       WHEN approved_at IS NOT NULL THEN 'paired'
       WHEN EXISTS(
         SELECT 1 FROM mechane.api_keys k WHERE k.id=login_key_id
         AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
       ) THEN 'pending' ELSE 'expired' END AS status`;

function unavailable() {
  return new RequestInvalid({ reason: 'The review client pairing is unavailable' });
}

export async function findReviewPair(context: StoreContext, input: SecretTarget, isLocked = false) {
  let lock = '';

  if (isLocked) {
    lock = 'FOR SHARE';
  }

  const result = await context.client.query<ReviewPair>(
    `SELECT id,principal_id,handle_nonce,expires_at::text FROM mechane.review_client_pairs
     WHERE workspace_id=$1 AND session_id=$2 AND token_hash=$3
       AND approved_at IS NOT NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
     ${lock}`,
    [input.workspaceId, input.sessionId, input.tokenHash],
  );

  const pair = result.rows[0];

  if (pair === undefined) {
    throw new KeyUnrecognized({});
  }

  return pair;
}

export function createReviewClientPairStore(context: StoreContext) {
  return {
    findReviewer: async (input: SecretTarget) => {
      const pair = await findReviewPair(context, input);

      return pair.principal_id;
    },
    start: (input: PairCreation) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);
        const { workspaceId, sessionId, principalId, keyId, pairId, tokenHash, userCode, handleNonce } = input;

        const loginExpiresAt = await lockWakeApprovalLogin({ context: transaction, keyId, principalId });

        await transaction.client.query(
          `DELETE FROM mechane.review_client_pairs WHERE id IN (
             SELECT id FROM mechane.review_client_pairs WHERE workspace_id=$1 AND principal_id=$2
             AND least(expires_at,revoked_at)<=clock_timestamp()-interval '1 day'
             ORDER BY expires_at LIMIT $3
           )`,
          [workspaceId, principalId, PAIR_MAX_ROWS],
        );

        const active = await transaction.client.query(
          `SELECT 1 FROM mechane.review_client_pairs p WHERE workspace_id=$1 AND principal_id=$2
           AND expires_at>clock_timestamp() AND revoked_at IS NULL
           AND (approved_at IS NOT NULL OR EXISTS (
             SELECT 1 FROM mechane.api_keys k WHERE k.id=p.login_key_id
               AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
           )) LIMIT $3`,
          [workspaceId, principalId, PAIR_MAX_ROWS],
        );

        if (active.rows.length >= PAIR_MAX_ROWS) {
          throw new RequestConflict({ reason: 'Revoke a review client pairing or wait for one to expire' });
        }

        const result = await transaction.client.query<{ readonly expires_at: string }>(
          `INSERT INTO mechane.review_client_pairs (workspace_id,session_id,principal_id,id,token_hash,user_code,handle_nonce,login_key_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING expires_at::text`,
          [workspaceId, sessionId, principalId, pairId, tokenHash, userCode, handleNonce, keyId],
        );

        const row = result.rows[0];

        if (row === undefined) {
          throw unavailable();
        }

        verifyWakeApprovalLoginWindow({ approvalExpiresAt: row.expires_at, loginExpiresAt });

        return { agent_id: session.agent_id, expires_at: new Date(row.expires_at).toISOString() };
      }),
    list: (input: WakeOwnerTarget) =>
      context.atomic(async (transaction) => {
        await lockWakeOwnerSession(transaction, input);

        const result = await transaction.client.query<{ readonly pair_id: string; readonly expires_at: string }>(
          `SELECT id AS pair_id,expires_at::text FROM mechane.review_client_pairs
           WHERE workspace_id=$1 AND session_id=$2 AND principal_id=$3
           AND approved_at IS NOT NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()
           ORDER BY approved_at DESC,id LIMIT $4`,
          [input.workspaceId, input.sessionId, input.principalId, PAIR_MAX_ROWS],
        );

        return { items: result.rows.map((row) => ({ ...row, expires_at: new Date(row.expires_at).toISOString() })) };
      }),
    read: (input: PairTarget) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        const result = await transaction.client.query<PairResult>(
          `SELECT ${projection} FROM mechane.review_client_pairs
           WHERE workspace_id=$1 AND session_id=$2 AND principal_id=$3 AND id=$4`,
          [input.workspaceId, input.sessionId, input.principalId, input.pairId],
        );

        const row = result.rows[0];

        if (row === undefined) {
          throw unavailable();
        }

        const state = {
          status: row.status,
          agent_id: session.agent_id,
          expires_at: new Date(row.expires_at).toISOString(),
        };

        if (row.status === 'pending') {
          return { ...state, user_code: row.user_code };
        }

        return state;
      }),
    approve: (input: PairTarget & { readonly userCode: string }) =>
      context.atomic(async (transaction) => {
        await lockWakeOwnerSession(transaction, input);

        const args = [input.workspaceId, input.sessionId, input.principalId, input.pairId, input.userCode];

        const result = await transaction.client.query(
          `WITH live_login AS (
             SELECT k.id,k.expires_at FROM mechane.review_client_pairs p
             JOIN mechane.api_keys k ON k.id=p.login_key_id
             WHERE p.id=$4 AND p.workspace_id=$1 AND p.session_id=$2 AND p.principal_id=$3
               AND k.principal_id=p.principal_id AND k.purpose='login' AND k.revoked_at IS NULL
               AND k.expires_at>clock_timestamp() FOR SHARE OF k
           )
           UPDATE mechane.review_client_pairs p SET approved_at=clock_timestamp(),
             expires_at=clock_timestamp()+make_interval(days => $6),login_key_id=NULL
           FROM live_login k
           WHERE p.workspace_id=$1 AND p.session_id=$2 AND p.principal_id=$3 AND p.id=$4 AND p.user_code=$5
           AND p.approved_at IS NULL AND p.revoked_at IS NULL AND p.expires_at>clock_timestamp()
           AND p.login_key_id=k.id AND k.expires_at>clock_timestamp() RETURNING p.id`,
          [...args, REVIEW_CLIENT_PAIR_DAYS],
        );

        if (result.rows.length === 0) {
          const existing = await transaction.client.query(
            `SELECT id FROM mechane.review_client_pairs
             WHERE workspace_id=$1 AND session_id=$2 AND principal_id=$3 AND id=$4 AND user_code=$5
             AND approved_at IS NOT NULL AND revoked_at IS NULL AND expires_at>clock_timestamp()`,
            args,
          );

          if (existing.rows.length === 0) {
            throw unavailable();
          }

          return { paired: true };
        }

        await recordConfigurationAudit({
          ...input,
          context: transaction,
          credentialId: input.pairId,
          action: 'review_client.paired',
          targetId: input.sessionId,
        });

        return { paired: true };
      }),
    revoke: (input: PairTarget) =>
      context.atomic(async (transaction) => {
        const result = await transaction.client.query(
          `UPDATE mechane.review_client_pairs SET revoked_at=clock_timestamp()
           WHERE workspace_id=$1 AND session_id=$2 AND principal_id=$3 AND id=$4 AND revoked_at IS NULL RETURNING id`,
          [input.workspaceId, input.sessionId, input.principalId, input.pairId],
        );

        if (result.rows.length > 0) {
          await recordConfigurationAudit({
            ...input,
            context: transaction,
            credentialId: input.pairId,
            action: 'review_client.revoked',
            targetId: input.sessionId,
          });
        }

        return { revoked: result.rows.length > 0 };
      }),
    poll: async (input: SecretTarget & { readonly pairId: string }) => {
      const result = await context.client.query<PairResult>(
        `SELECT ${projection} FROM mechane.review_client_pairs
         WHERE workspace_id=$1 AND session_id=$2 AND id=$3 AND token_hash=$4`,
        [input.workspaceId, input.sessionId, input.pairId, input.tokenHash],
      );

      const row = result.rows[0];

      switch (row?.status) {
        case 'pending':
        case 'paired':
          return { status: row.status, expires_at: new Date(row.expires_at).toISOString() };
        case 'expired':
        case 'revoked':
        case undefined:
          throw new KeyUnrecognized({});
      }
    },
  };
}
