import { lockWorkspace, lockWorkspaceAuthority, recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized } from '@mechane/protocol';
import { ACTIVE_WAKE_GRANT_MAX_ROWS } from './exo-wake-grant.ts';
import type { WakeGrant, WakeOwnerTarget } from './exo-wake-grant.ts';

type Pending = { readonly exoWorkspaceId: string; readonly grantId: string };
type Retirement = Pick<WakeGrant, 'workspaceId' | 'sessionId' | 'grantId' | 'tokenHash'>;
type Resolution = {
  readonly exoWorkspaceId: string;
  readonly accepted: ReadonlyArray<string>;
  readonly retired: ReadonlyArray<string>;
};
type PendingQuery = { readonly context: StoreContext; readonly input: WakeOwnerTarget };
type RetirementQuery = { readonly context: StoreContext; readonly input: Retirement };
type UpdatedPairing = { readonly workspaceId: string; readonly principalId: string; readonly grantId: string };

async function pendingPairings({ context, input }: PendingQuery) {
  await lockWorkspaceAuthority({ ...input, context, isOwnerRequired: true });

  const result = await context.client.query<Pending>(
    `SELECT pairing_workspace AS "exoWorkspaceId",id AS "grantId" FROM mechane.exo_wake_grants
     WHERE workspace_id=$1 AND session_id=$2 AND issuer_id=$3 AND revoked_at IS NULL AND expires_at>clock_timestamp()
       AND pairing_check_at IS NOT NULL ORDER BY pairing_check_at,id LIMIT $4`,
    [input.workspaceId, input.sessionId, input.principalId, ACTIVE_WAKE_GRANT_MAX_ROWS],
  );

  return result.rows;
}

// Defer each attempt before contacting exo so an unavailable workspace cannot starve the rest.
async function claimPairings(context: StoreContext) {
  const result = await context.client.query<Pending>(
    `UPDATE mechane.exo_wake_grants SET pairing_check_at=clock_timestamp()+interval '1 hour'
     WHERE id IN (SELECT id FROM mechane.exo_wake_grants
       WHERE revoked_at IS NULL AND pairing_check_at<=clock_timestamp() AND expires_at>clock_timestamp()
       ORDER BY pairing_check_at,id LIMIT $1 FOR UPDATE SKIP LOCKED)
     RETURNING pairing_workspace AS "exoWorkspaceId",id AS "grantId"`,
    [ACTIVE_WAKE_GRANT_MAX_ROWS],
  );

  return result.rows;
}

async function retire({ context, input }: RetirementQuery) {
  await lockWorkspace({ client: context.client, workspaceId: input.workspaceId });

  const result = await context.client.query(
    `SELECT id FROM mechane.exo_wake_grants WHERE workspace_id=$1 AND session_id=$2
       AND id=$3 AND token_hash=$4 AND pairing_purpose IS NOT NULL FOR UPDATE`,
    [input.workspaceId, input.sessionId, input.grantId, input.tokenHash],
  );

  if (result.rows.length === 0) throw new KeyUnrecognized({});

  await resolvePairings({ context, retired: [input.grantId], accepted: [] });
}

type Update = Pick<Resolution, 'accepted' | 'retired'> & {
  readonly context: StoreContext;
  readonly exoWorkspaceId?: string;
};

// Only the exact bearer can retire an acknowledged grant. Status checks apply to unresolved handoffs alone.
async function resolvePairings({ context, exoWorkspaceId, retired, accepted }: Update) {
  if (exoWorkspaceId !== undefined && retired.length > 0) {
    // A recovery batch can span several owners. Serialize with paid dispatch in a stable workspace order.
    await context.client.query(
      `SELECT id FROM mechane.workspaces WHERE id IN (
         SELECT workspace_id FROM mechane.exo_wake_grants WHERE pairing_workspace=$1 AND id=ANY($2::uuid[])
       ) ORDER BY id FOR NO KEY UPDATE`,
      [exoWorkspaceId, retired],
    );
  }

  const result = await context.client.query<UpdatedPairing>(
    `UPDATE mechane.exo_wake_grants SET pairing_check_at=NULL,
       revoked_at=CASE WHEN id=ANY($1::uuid[]) THEN clock_timestamp() END
     WHERE id=ANY($2::uuid[]) AND pairing_purpose IS NOT NULL AND revoked_at IS NULL
       AND ($3::text IS NULL OR pairing_workspace=$3 AND pairing_check_at IS NOT NULL)
     RETURNING workspace_id AS "workspaceId",issuer_id AS "principalId",id AS "grantId"`,
    [retired, [...retired, ...accepted], exoWorkspaceId],
  );

  for (const row of result.rows) {
    if (retired.includes(row.grantId)) {
      await recordConfigurationAudit({
        ...row,
        context,
        action: 'exo.pairing-retired',
        credentialId: row.grantId,
        targetId: row.grantId,
      });
    }
  }
}

export function pairingRecovery(context: StoreContext) {
  return {
    pendingPairings: (input: WakeOwnerTarget) =>
      context.atomic((transaction) => pendingPairings({ context: transaction, input })),
    claimPairings: () => claimPairings(context),
    resolvePairings: (input: Resolution) =>
      context.atomic((transaction) => resolvePairings({ context: transaction, ...input })),
    retire: (input: Retirement) => context.atomic((transaction) => retire({ context: transaction, input })),
  };
}
