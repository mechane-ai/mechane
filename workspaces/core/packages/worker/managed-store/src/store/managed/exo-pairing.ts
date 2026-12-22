import { lockWorkspaceAuthority, recordConfigurationAudit, StoredText } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { ExoPairPurpose, ProgramRevisionId, RequestConflict } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId } from '@mechane/records';
import { Schema } from 'effect';
import { pairingRecovery } from './exo-pairing-recovery.ts';
import { insertWakeGrant, lockWakeOwnerSession } from './exo-wake-grant.ts';
import type { PairingScope, PairingTicket, WakeGrant } from './exo-wake-grant.ts';
import { bindExecution } from './program-permissions.ts';

const TARGET_MAX_ROWS = 50;
const Target = Schema.Struct({
  sessionId: ManagedSessionId,
  agentId: ManagedAgentId,
  agentName: Schema.NonEmptyString,
  title: StoredText,
  revision: Schema.NullOr(ProgramRevisionId),
});

type Session = Omit<typeof Target.Type, 'revision'> & { readonly revision?: string };
type Selection = WorkspaceActor & PairingScope;
type Approval = Selection & PairingTicket & WakeGrant & { readonly revision?: string };
type Review = { readonly context: StoreContext; readonly input: Selection; readonly sessionId?: string };
type Pairing = { readonly context: StoreContext; readonly input: Approval };
type Replay = { readonly expiresAt: string };

async function targets({ context, input, sessionId }: Review): Promise<ReadonlyArray<Session>> {
  const { workspaceId, principalId, program, purpose } = input;

  if ((purpose === ExoPairPurpose.Program) !== (program !== undefined)) {
    throw new RequestConflict({ reason: 'Review the program requested by exo.' });
  }

  const result = await context.client.query(
    `SELECT s.id AS "sessionId",s.agent_id AS "agentId",v.definition->>'name' AS "agentName",
       coalesce(s.configuration->>'title','') AS title,p.active_revision AS revision
     FROM mechane.managed_sessions s
     JOIN mechane.workspaces w ON (w.id,w.personal_owner_id)=(s.workspace_id,s.creator_id)
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.creator_id)=(s.workspace_id,s.agent_id,s.creator_id)
     JOIN mechane.managed_agent_versions v ON (v.agent_id,v.version)=(a.id,a.version)
     LEFT JOIN mechane.programs p ON (p.workspace_id,p.agent_id,p.name)=(s.workspace_id,s.agent_id,$3)
     WHERE s.workspace_id=$1 AND s.creator_id=$2 AND ($4::text IS NULL OR s.id=$4)
       AND a.archived_at IS NULL AND s.archived_at IS NULL AND s.status<>'terminated'
       AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_import_sessions WHERE session_id=s.id)
       AND NOT EXISTS (SELECT 1 FROM mechane.program_authors WHERE session_id=s.id)
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_runs WHERE session_id=s.id)
       AND ($3::text IS NULL OR EXISTS (SELECT 1 FROM mechane.tested_program_revisions r
         WHERE (r.workspace_id,r.agent_id,r.name,r.revision)=(p.workspace_id,p.agent_id,p.name,p.active_revision)))
     ORDER BY s.updated_at DESC,s.id LIMIT $5 FOR SHARE OF s,a`,
    [workspaceId, principalId, program, sessionId, TARGET_MAX_ROWS],
  );

  return Schema.decodeUnknownSync(Schema.Array(Target))(result.rows).map(({ revision, ...session }) => {
    if (revision === null) return session;

    return { ...session, revision };
  });
}

async function replay({ context, input }: Pairing) {
  const { workspaceId, principalId, sessionId, grantId, grantDays, tokenHash, purpose, program } = input;

  const result = await context.client.query<Replay>(
    `SELECT g.expires_at::text AS "expiresAt" FROM mechane.exo_wake_grants g
     JOIN mechane.exo_personal_message_grants c ON c.grant_id=g.id
     WHERE g.workspace_id=$1 AND g.issuer_id=$2 AND g.session_id=$3 AND g.id=$4
       AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
       AND g.grant_days=$5 AND g.token_hash=$6 AND g.pairing_purpose=$7
       AND g.paired_program IS NOT DISTINCT FROM $8::text
       AND (g.pairing_workspace IS NULL OR g.pairing_workspace=$9)
       AND (g.sealed_revision IS NOT NULL OR EXISTS (
         SELECT 1 FROM mechane.program_execution_grants p
         WHERE (p.workspace_id,p.agent_id,p.name,p.grant_id)=(g.workspace_id,c.agent_id,$8,g.id)))
     FOR UPDATE OF g`,
    [workspaceId, principalId, sessionId, grantId, grantDays, tokenHash, purpose, program, input.exoWorkspaceId],
  );

  const previous = result.rows[0];

  if (previous === undefined) return null;

  return new Date(previous.expiresAt).toISOString();
}

async function pair({ context, input }: Pairing) {
  const { sessionId, grantId, program } = input;

  await lockWakeOwnerSession(context, input);

  const [target] = await targets({ context, input, sessionId });

  if (target === undefined || target.revision !== input.revision) {
    throw new RequestConflict({ reason: 'Review the current session and active program in mechane.' });
  }

  // A missing approval after revocation must conflict with the original grant ID, never restore consent.
  const previous = await replay({ context, input });

  if (previous !== null) return previous;

  const expiresAt = await insertWakeGrant(context, { ...input, pairing: input });

  if (program !== undefined) {
    await bindExecution({ context, target: { ...input, agentId: target.agentId, name: program } });
  } else {
    await recordConfigurationAudit({ ...input, context, targetId: grantId, action: 'exo.sealed-runs-enabled' });
  }

  return expiresAt;
}

export function pairingOperations(context: StoreContext) {
  return {
    ...pairingRecovery(context),
    targets: (input: Selection) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        return await targets({ context: transaction, input });
      }),
    pair: (input: Approval) => context.atomic((transaction) => pair({ context: transaction, input })),
  };
}
