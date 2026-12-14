import { recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import {
  EXO_WAKE_SHORT_GRANT_DAYS,
  ExoWakeRequestStatus,
  KeyUnrecognized,
  RequestConflict,
  RequestInvalid,
} from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { insertWakeGrant, lockRenewalRevision, lockWakeOwnerSession, renewWakeGrant } from './exo-wake-grant.ts';
import type { WakeOwnerTarget } from './exo-wake-grant.ts';
import { findReviewPair } from './review-client-pairs.ts';
import type { ReviewPair } from './review-client-pairs.ts';
import { lockWakeApprovalLogin, verifyWakeApprovalLoginWindow } from './wake-approval-login.ts';

const PENDING_WAKE_REQUEST_MAX_ROWS = 20;
type Target = WakeOwnerTarget & { readonly requestId: string };
type WithGrantDays = { readonly grantDays?: ExoWakeGrantDays; readonly renewGrantId?: string };
type ReviewTarget = Target & { readonly tokenHash: string; readonly continuationKey: string };
type ReviewDecision = ReviewTarget & { readonly reviewHandle: string; readonly decision: 'approve' | 'deny' };
type Creation = Target & WithGrantDays & { readonly tokenHash: string; readonly keyId: string };
type CreationRow = {
  readonly renew_grant_id: string | null;
  readonly request_id: string;
  readonly expires_at: string;
  readonly grant_days: ExoWakeGrantDays;
};

type Receipt = CreationRow & {
  readonly agent_id: string;
  readonly status: (typeof ExoWakeRequestStatus)[keyof typeof ExoWakeRequestStatus];
};

type ApprovalRow = Omit<Receipt, 'agent_id'> & { readonly renew_revision: string | null; readonly token_hash: string };

function unavailable() {
  return new RequestInvalid({ reason: 'The wake approval request is unavailable' });
}

function issued(row: CreationRow, agentId: string) {
  const receipt = {
    request_id: row.request_id,
    agent_id: agentId,
    expires_at: new Date(row.expires_at).toISOString(),
    grant_days: row.grant_days,
  };

  if (row.renew_grant_id === null) {
    return receipt;
  }

  return { ...receipt, renew_grant_id: row.renew_grant_id };
}

export function createExoWakeRequestStore(context: StoreContext) {
  return {
    create: (input: Creation) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);

        const loginExpiresAt = await lockWakeApprovalLogin({ context: transaction, ...input });

        const issuer = [input.workspaceId, input.principalId];

        await transaction.client.query(
          `DELETE FROM mechane.exo_wake_requests WHERE workspace_id=$1 AND issuer_id=$2
           AND approved_at IS NULL AND denied_expires_at IS NULL AND expires_at<=clock_timestamp()-interval '1 day'`,
          issuer,
        );

        const target = [...issuer, input.sessionId, input.tokenHash];
        const grantDays = input.grantDays ?? EXO_WAKE_SHORT_GRANT_DAYS;

        const prior = await transaction.client.query<CreationRow>(
          `SELECT id AS request_id,renew_grant_id,coalesce(denied_expires_at,expires_at)::text AS expires_at,grant_days FROM mechane.exo_wake_requests
           WHERE workspace_id=$1 AND issuer_id=$2 AND session_id=$3 AND token_hash=$4`,
          target,
        );

        const existing = prior.rows[0];

        if (existing !== undefined) {
          if (existing.grant_days !== grantDays || existing.renew_grant_id !== (input.renewGrantId ?? null)) {
            throw new RequestConflict({ reason: 'The wake request already has a different grant or duration' });
          }

          return issued(existing, session.agent_id);
        }

        const pending = await transaction.client.query(
          `SELECT 1 FROM mechane.exo_wake_requests r JOIN mechane.api_keys k ON k.id=r.login_key_id
           WHERE r.workspace_id=$1 AND r.issuer_id=$2 AND r.approved_at IS NULL AND r.denied_expires_at IS NULL AND r.expires_at>clock_timestamp()
           AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp() LIMIT $3`,
          [...issuer, PENDING_WAKE_REQUEST_MAX_ROWS],
        );

        if (pending.rows.length >= PENDING_WAKE_REQUEST_MAX_ROWS) {
          throw new RequestConflict({
            reason: 'Approve or let an existing wake request expire before starting another',
          });
        }

        const revision = await renewalRevision(transaction, input);

        const created = await transaction.client.query<CreationRow>(
          `INSERT INTO mechane.exo_wake_requests (workspace_id,issuer_id,session_id,token_hash,id,login_key_id,grant_days,renew_grant_id,renew_revision)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING id AS request_id,expires_at::text,grant_days,renew_grant_id`,
          [...target, input.requestId, input.keyId, grantDays, input.renewGrantId ?? null, revision],
        );

        const row = created.rows[0];

        if (row === undefined) {
          throw new RequestConflict({ reason: 'The exo wake approval request was not created' });
        }

        verifyWakeApprovalLoginWindow({ approvalExpiresAt: row.expires_at, loginExpiresAt });

        return issued(row, session.agent_id);
      }),
    read: async (input: Target) => {
      const result = await context.client.query<Receipt>(
        `SELECT r.id AS request_id,r.renew_grant_id,s.agent_id,coalesce(r.denied_expires_at,r.expires_at)::text AS expires_at,r.grant_days,
           CASE WHEN r.approved_at IS NOT NULL THEN 'approved'
             WHEN r.denied_expires_at IS NOT NULL THEN 'denied'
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

    approve: (input: Target & WithGrantDays) =>
      context.atomic(async (transaction) => {
        const session = await lockWakeOwnerSession(transaction, input);
        const row = await lockRequest(transaction, input);
        const receipt = { ...issued(row, session.agent_id), status: row.status };

        if (row.status !== ExoWakeRequestStatus.Pending) {
          return receipt;
        }

        if (row.renew_grant_id !== (input.renewGrantId ?? null)) {
          throw new RequestConflict({ reason: 'Confirm the exact wake grant to renew' });
        }

        if (row.grant_days !== (input.grantDays ?? EXO_WAKE_SHORT_GRANT_DAYS)) {
          throw new RequestConflict({ reason: 'The approval duration does not match the wake request' });
        }

        const status = await approveRequest({ context: transaction, input, row });

        return { ...receipt, status };
      }),
    review: (input: ReviewTarget) =>
      context.atomic(async (transaction) => {
        const { row, receipt, handle } = await lockReview(transaction, input);

        return { ...receipt, status: row.status, review_handle: handle };
      }),
    decide: (input: ReviewDecision) =>
      context.atomic(async (transaction) => {
        const { pair, row, receipt, target, handle } = await lockReview(transaction, input);

        const handleEncoder = new TextEncoder();

        if (!timingSafeEqual(handleEncoder.encode(input.reviewHandle), handleEncoder.encode(handle))) {
          throw new RequestInvalid({ reason: 'Review the exact wake request before submitting a decision' });
        }

        if (row.status !== ExoWakeRequestStatus.Pending) {
          return { ...receipt, status: row.status };
        }

        if (input.decision === 'deny') {
          const status = await denyRequest({ context: transaction, input: target, pair });

          return { ...receipt, status };
        }

        const status = await approveRequest({ context: transaction, input: target, row, pair });

        return { ...receipt, status };
      }),
  };
}

async function renewalRevision(context: StoreContext, input: Creation) {
  if (input.renewGrantId === undefined) {
    return null;
  }

  return await lockRenewalRevision(context, { ...input, grantId: input.renewGrantId });
}

async function lockRequest(context: StoreContext, input: Target): Promise<ApprovalRow> {
  const result = await context.client.query<ApprovalRow>(
    `SELECT r.id AS request_id,r.renew_grant_id,r.renew_revision,r.token_hash,coalesce(r.denied_expires_at,r.expires_at)::text AS expires_at,r.grant_days,
       CASE WHEN r.approved_at IS NOT NULL THEN 'approved'
         WHEN r.denied_expires_at IS NOT NULL THEN 'denied'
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

  return row;
}

async function lockReview(context: StoreContext, input: ReviewTarget) {
  const target = {
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    requestId: input.requestId,
    principalId: input.principalId,
  };

  const session = await lockWakeOwnerSession(context, target);
  const pair = await findReviewPair(context, input, true);

  if (pair.principal_id !== input.principalId) {
    throw new KeyUnrecognized({});
  }

  const row = await lockRequest(context, target);
  const receipt = issued(row, session.agent_id);

  const binding = [
    'exo_wake',
    pair.id,
    pair.principal_id,
    pair.expires_at,
    pair.handle_nonce,
    target.workspaceId,
    target.sessionId,
    receipt.request_id,
    receipt.agent_id,
    receipt.expires_at,
    receipt.grant_days,
    row.token_hash,
  ];

  if (row.renew_grant_id !== null) {
    binding.push(row.renew_grant_id, row.renew_revision ?? '');
  }

  const handle = createHmac('sha256', input.continuationKey).update(JSON.stringify(binding)).digest('hex');

  return { pair, row, receipt, handle, target };
}

type ApprovalInput = {
  readonly context: StoreContext;
  readonly input: Target;
  readonly row: ApprovalRow;
  readonly pair?: ReviewPair;
};

async function approveRequest({ context, input, row, pair }: ApprovalInput) {
  const approved = await context.client.query(
    `UPDATE mechane.exo_wake_requests r SET approved_at=clock_timestamp() FROM mechane.api_keys k
     WHERE r.id=$1 AND r.login_key_id=k.id AND r.approved_at IS NULL AND r.denied_expires_at IS NULL
     AND r.expires_at>clock_timestamp()
     AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
     AND ($2::timestamptz IS NULL OR $2::timestamptz>clock_timestamp()) RETURNING r.id`,
    [input.requestId, pair?.expires_at ?? null],
  );

  if (approved.rows.length === 0) {
    return ExoWakeRequestStatus.Expired;
  }

  const grant = { ...input, tokenHash: row.token_hash, grantDays: row.grant_days };

  if (row.renew_grant_id === null) {
    await insertWakeGrant(context, { ...grant, grantId: input.requestId });
  } else {
    await renewWakeGrant(context, { ...grant, grantId: row.renew_grant_id, revision: row.renew_revision });
  }

  const audit = { ...input, context, targetId: input.requestId };

  if (pair === undefined) {
    await recordConfigurationAudit({ ...audit, action: 'exo_wake_request.approved.browser' });
  } else {
    await recordConfigurationAudit({
      ...audit,
      credentialId: pair.id,
      action: 'exo_wake_request.approved.agent_relay',
    });
  }

  return ExoWakeRequestStatus.Approved;
}

type DenialInput = { readonly context: StoreContext; readonly input: Target; readonly pair: ReviewPair };

async function denyRequest({ context, input, pair }: DenialInput) {
  // Older workers treat the row as expired. Retain the original expiry for this decision and its retries.
  const denied = await context.client.query(
    `UPDATE mechane.exo_wake_requests r
     SET denied_expires_at=r.expires_at,expires_at=clock_timestamp() FROM mechane.api_keys k
     WHERE r.id=$1 AND r.login_key_id=k.id AND r.approved_at IS NULL AND r.denied_expires_at IS NULL
     AND r.expires_at>clock_timestamp() AND k.revoked_at IS NULL AND k.expires_at>clock_timestamp()
     AND $2::timestamptz>clock_timestamp() RETURNING r.id`,
    [input.requestId, pair.expires_at],
  );

  if (denied.rows.length === 0) {
    return ExoWakeRequestStatus.Expired;
  }

  await recordConfigurationAudit({
    ...input,
    context,
    credentialId: pair.id,
    action: 'exo_wake_request.denied.agent_relay',
    targetId: input.requestId,
  });

  return ExoWakeRequestStatus.Denied;
}
