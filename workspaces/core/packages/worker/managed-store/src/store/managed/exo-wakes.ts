import { lockWorkspaceAuthority, recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { ExoPairPurpose, ExoSkillKind, isExoSkill, KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import type { ExoWakeGrantDays } from '@mechane/protocol';
import { pairingOperations } from './exo-pairing.ts';
import { insertWakeGrant, lockWakeOwnerSession } from './exo-wake-grant.ts';
import type { WakeGrant } from './exo-wake-grant.ts';
import { readWakeCommandDigest } from './installed-command-access.ts';

type SessionTarget = { readonly workspaceId: string; readonly sessionId: string };
type OwnerTarget = SessionTarget & WorkspaceActor;

type GrantRow = { readonly grant_id: string; readonly expires_at: string; readonly grant_days: ExoWakeGrantDays };
type Pairing = { readonly pairing_purpose: ExoPairPurpose | null; readonly paired_program: string | null };
type ListedGrant = GrantRow & Pairing & { readonly sealed_runs: boolean };
type GrantTarget = OwnerTarget & { readonly grantId: string };
type SealedConsent = GrantTarget & { readonly isEnabled: boolean };
type WakeCredential = SessionTarget & { readonly tokenHash: string };
type WakeInput = WakeCredential & {
  readonly occurrenceId: string;
  readonly runId: string;
  readonly commandDigest?: string;
};
type Admission = SessionTarget & {
  readonly agentId: string;
  readonly grantId: string;
  readonly credentialRevision: string;
  readonly occurrenceId: string;
  readonly runId: string;
  readonly commandDigest: string | null;
};
type Receipt = { readonly admission_id: string };
type Occurrence = { readonly is_admitted: boolean; readonly admission_id: string | null };
type AuthorizedGrant = GrantRow &
  Pairing & {
    readonly sealed_revision: string | null;
    readonly skill: boolean;
    readonly skill_kind: string | null;
    readonly issuer_id: string;
    readonly revision: string;
  };

// Start and replay hold the workspace lock before locking the owner's grant and its session.
export async function lockSealedCredential(context: StoreContext, input: WakeCredential) {
  const { grant } = await lockWakeCredential(context, input);

  if (grant.pairing_purpose === ExoPairPurpose.Program || grant.sealed_revision === null) throw new KeyUnrecognized({});

  return { grant_id: grant.grant_id, issuer_id: grant.issuer_id, sealed_revision: grant.sealed_revision };
}

async function configureSealedRuns(context: StoreContext, input: SealedConsent) {
  const { workspaceId, sessionId, grantId, principalId, isEnabled } = input;
  const authority = await lockWorkspaceAuthority({ ...input, context, isOwnerRequired: true });

  if (authority.personal_owner_id !== principalId) {
    throw new RequestConflict({ reason: 'Choose your personal workspace for sealed exo runs.' });
  }

  const result = await context.client.query(
    `UPDATE mechane.exo_wake_grants SET sealed_revision=CASE WHEN $5 THEN coalesce(sealed_revision,gen_random_uuid()) END
     WHERE workspace_id=$1 AND session_id=$2 AND id=$3 AND issuer_id=$4
       AND (NOT $5 OR pairing_purpose IS NULL AND EXISTS (SELECT 1 FROM mechane.exo_personal_message_grants WHERE grant_id=$3))`,
    [workspaceId, sessionId, grantId, principalId, isEnabled],
  );

  if (result.rowCount !== 1) {
    throw new RequestConflict({ reason: 'Choose your own current message wake grant for this session.' });
  }

  const audit = { ...input, context, targetId: grantId };

  if (isEnabled) {
    await recordConfigurationAudit({ ...audit, action: 'exo.sealed-runs-enabled' });
  } else {
    await recordConfigurationAudit({ ...audit, action: 'exo.sealed-runs-revoked' });
  }
}

async function lockWakeCredential(context: StoreContext, input: WakeCredential) {
  await lockWakeWorkspace(context, input.workspaceId);

  const result = await context.client.query<AuthorizedGrant>(
    `SELECT g.id AS grant_id,g.issuer_id,coalesce(g.credential_revision,g.id) AS revision,g.grant_days,g.expires_at::text,
     g.pairing_purpose,g.paired_program,c.sealed_revision,i.skill_access IS NOT NULL AS skill,i.skill_access->>'sourceKind' AS skill_kind
     FROM mechane.exo_wake_grants g
     LEFT JOIN mechane.exo_personal_message_grants c ON c.grant_id=g.id
     JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(g.workspace_id,g.session_id)
     LEFT JOIN mechane.exo_import_sessions i ON (i.workspace_id,i.session_id)=(g.workspace_id,g.session_id)
     JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
     JOIN mechane.workspaces w ON w.id=g.workspace_id
     WHERE g.workspace_id=$1 AND g.session_id=$2 AND g.token_hash=$3
     AND (g.pairing_purpose IS NULL OR c.agent_creator_id=c.issuer_id)
     AND (g.paired_program IS NULL OR EXISTS (
       SELECT 1 FROM mechane.program_execution_grants b JOIN mechane.programs p USING(workspace_id,agent_id,name)
       WHERE b.workspace_id=g.workspace_id AND b.agent_id=c.agent_id AND b.name=g.paired_program
         AND b.grant_id=g.id AND p.active_revision IS NOT NULL))
     AND (i.skill_access IS NULL OR (g.id=i.grant_id AND g.command_digest IS NULL))
     AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND m.role='owner' AND s.archived_at IS NULL AND s.status<>'terminated'
     AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF g,s,m`,
    [input.workspaceId, input.sessionId, input.tokenHash],
  );

  const grant = result.rows[0];

  if (grant === undefined) {
    throw new KeyUnrecognized({});
  }

  const commandDigest = await readWakeCommandDigest(context, { ...input, grantId: grant.grant_id });

  return { grant, commandDigest };
}

async function lockWakeWorkspace(context: StoreContext, workspaceId: string) {
  // Provider budget admission takes the workspace before locking the same session.
  await context.client.query('SELECT id FROM mechane.workspaces WHERE id=$1 FOR SHARE', [workspaceId]);
}

async function reserveWake({ transaction, input }: { readonly transaction: StoreContext; readonly input: WakeInput }) {
  const { grant, commandDigest } = await lockWakeCredential(transaction, input);

  if (grant.pairing_purpose !== null) throw new KeyUnrecognized({});

  if ((input.commandDigest ?? null) !== commandDigest) {
    throw new RequestConflict({ reason: 'The wake command differs from the approved installation' });
  }

  const key = [input.occurrenceId, grant.grant_id, input.runId, commandDigest];

  // Retired skills can replay admission receipts but cannot accept new work.
  const canWake = !grant.skill || isExoSkill(grant.skill_kind);

  if (canWake) {
    await transaction.client.query(
      `INSERT INTO mechane.exo_wake_occurrences (id,grant_id,work_run_id,command_digest)
           VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
      key,
    );
  }

  const occurred = await transaction.client.query<Occurrence>(
    `SELECT admitted_at IS NOT NULL AS is_admitted,admission_id
           FROM mechane.exo_wake_occurrences WHERE id=$1 AND grant_id=$2 AND work_run_id=$3
           AND command_digest IS NOT DISTINCT FROM $4`,
    key,
  );

  const occurrence = occurred.rows[0];

  if (!canWake && !occurrence?.is_admitted) throw new KeyUnrecognized({});

  if (occurrence === undefined) {
    throw new RequestConflict({ reason: 'The wake occurrence conflicts with existing work' });
  }

  const scope = { workspaceId: input.workspaceId, principalId: grant.issuer_id, isAdmin: true };

  return {
    scope,
    grantId: grant.grant_id,
    credentialRevision: grant.revision,
    sessionId: input.sessionId,
    commandDigest,
    isSkill: grant.skill,
    isAdmitted: occurrence.is_admitted,
    admissionId: occurrence.admission_id,
  };
}

function publicGrant(row: GrantRow & Pairing) {
  const { grant_id, grant_days, pairing_purpose, paired_program } = row;
  const grant = { grant_id, grant_days, expires_at: new Date(row.expires_at).toISOString() };

  if (pairing_purpose === null) return grant;

  if (paired_program === null) return { ...grant, purpose: pairing_purpose };

  return { ...grant, purpose: pairing_purpose, program: paired_program };
}

function grantOperations(context: StoreContext) {
  return {
    ...pairingOperations(context),
    configureSealedRuns: (input: SealedConsent) =>
      context.atomic((transaction) => configureSealedRuns(transaction, input)),
    list: (input: OwnerTarget) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query<ListedGrant>(
          `SELECT g.id AS grant_id,g.expires_at::text,g.grant_days,g.pairing_purpose,g.paired_program,c.sealed_revision IS NOT NULL AS sealed_runs
           FROM mechane.exo_wake_grants g LEFT JOIN mechane.exo_personal_message_grants c ON c.grant_id=g.id
           WHERE g.workspace_id=$1 AND g.session_id=$2 AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
           ORDER BY g.expires_at DESC,g.id`,
          [input.workspaceId, input.sessionId],
        );

        return result.rows.map((row) => ({ ...publicGrant(row), sealed_runs: row.sealed_runs }));
      }),
    issue: (input: WakeGrant) =>
      context.atomic(async (transaction) => {
        await lockWakeOwnerSession(transaction, input);

        return await insertWakeGrant(transaction, input);
      }),
    revoke: (input: GrantTarget) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query(
          `UPDATE mechane.exo_wake_grants SET revoked_at=coalesce(revoked_at,clock_timestamp())
           WHERE workspace_id=$1 AND id=$2 AND session_id=$3 RETURNING id`,
          [input.workspaceId, input.grantId, input.sessionId],
        );

        return result.rows.length > 0;
      }),
  };
}

export function createExoWakeStore(context: StoreContext) {
  return {
    ...grantOperations(context),
    inspect: (input: WakeCredential) =>
      context.atomic(async (transaction) => {
        const { grant, commandDigest } = await lockWakeCredential(transaction, input);

        return { ...publicGrant(grant), command_digest: commandDigest, sealed_runs: grant.sealed_revision !== null };
      }),
    reserve: (input: WakeInput) => context.atomic((transaction) => reserveWake({ transaction, input })),
    withAdmission: <Result>(input: Admission, commit: () => Promise<Result>) =>
      context.atomic(async (transaction) => {
        await lockWakeWorkspace(transaction, input.workspaceId);

        const authorization = await transaction.client.query(
          `SELECT o.id FROM mechane.exo_wake_grants g
           JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(g.workspace_id,g.session_id)
           JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
           JOIN mechane.workspaces w ON w.id=g.workspace_id
           JOIN mechane.exo_wake_occurrences o ON o.grant_id=g.id
           LEFT JOIN mechane.exo_import_sessions i ON (i.workspace_id,i.session_id)=(g.workspace_id,g.session_id)
           WHERE g.workspace_id=$1 AND g.session_id=$2 AND s.agent_id=$3 AND g.id=$4 AND o.id=$5
           AND (i.skill_access IS NULL OR (g.id=i.grant_id AND g.command_digest IS NULL AND i.skill_access->>'sourceKind'=$9))
           AND g.pairing_purpose IS NULL AND o.work_run_id=$6 AND o.command_digest IS NOT DISTINCT FROM $7 AND coalesce(g.credential_revision,g.id)=$8
           AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND m.role='owner' AND s.archived_at IS NULL AND s.status<>'terminated'
           AND NOT coalesce((w.policy->>'isSuspended')::boolean,false) FOR SHARE OF g,s,m,o`,
          [
            input.workspaceId,
            input.sessionId,
            input.agentId,
            input.grantId,
            input.occurrenceId,
            input.runId,
            input.commandDigest,
            input.credentialRevision,
            ExoSkillKind.literal,
          ],
        );

        if (authorization.rows.length === 0) {
          throw new KeyUnrecognized({});
        }

        const commandDigest = await readWakeCommandDigest(transaction, input);

        if (commandDigest !== input.commandDigest) {
          throw new KeyUnrecognized({});
        }

        return await commit();
      }),
    acknowledge: async (input: Pick<Admission, 'grantId' | 'occurrenceId' | 'runId'>) => {
      const result = await context.client.query<Receipt>(
        `UPDATE mechane.exo_wake_occurrences SET admitted_at=coalesce(admitted_at,clock_timestamp()),
         admission_id=coalesce(admission_id,gen_random_uuid())
         WHERE id=$1 AND grant_id=$2 AND work_run_id=$3 RETURNING admission_id`,
        [input.occurrenceId, input.grantId, input.runId],
      );
      const receipt = result.rows[0];

      if (receipt === undefined) {
        throw new RequestConflict({ reason: 'The reserved wake occurrence is unavailable' });
      }

      return receipt.admission_id;
    },
  };
}
