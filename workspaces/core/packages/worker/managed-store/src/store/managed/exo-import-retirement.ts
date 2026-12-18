import { createCredentialStore } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { exoGarminReference, exoWriterReference } from '@mechane/protocol';
import type { ExoImportSourceKind } from '@mechane/protocol';
import { createManagedAgentStore } from './agents.ts';

type Retirement = {
  readonly store: { readonly context: StoreContext; readonly keyring: CredentialKeyring };
  readonly input: WorkspaceActor & {
    readonly sourceId: string;
    readonly sourceKind: ExoImportSourceKind;
    readonly agentId: string;
  };
  readonly session: { readonly sessionId: string; readonly agentId: string; readonly grantId: string };
  readonly garmin: { readonly reference: string; readonly writer: string } | null;
};

// The installer holds the workspace lock and has revoked the old grant. A wake target alone is
// not proof of ownership. Require a dedicated session that mechane provisioned for this assignment.
export async function retireImportResources({ store, input, session, garmin }: Retirement) {
  const { context, keyring } = store;
  const { workspaceId, principalId, sourceId, agentId } = input;
  const { grantId, sessionId, agentId: managedAgentId } = session;
  const owned = await context.client.query(
    `SELECT 1 FROM mechane.exo_import_sessions i
     JOIN mechane.managed_sessions s ON (s.workspace_id,s.id,s.creator_id)=(i.workspace_id,i.session_id,i.principal_id)
     JOIN mechane.managed_agents a ON (a.workspace_id,a.id,a.creator_id)=(s.workspace_id,s.agent_id,s.creator_id)
     WHERE (i.workspace_id,i.principal_id,i.source_id,i.exo_agent_id,i.session_id,i.grant_id)=($1,$2,$3,$4,$5,$6)
       AND a.id=$7 AND a.archived_at IS NULL AND s.status='idle' AND s.archived_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM mechane.managed_sessions
         WHERE workspace_id=$1 AND agent_id=$7 AND id<>$5 AND archived_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM mechane.managed_routines WHERE workspace_id=$1 AND agent_id=$7)
       AND NOT EXISTS (SELECT 1 FROM mechane.managed_deployments WHERE workspace_id=$1 AND agent_id=$7 AND archived_at IS NULL)
       AND NOT EXISTS (SELECT 1 FROM mechane.sharing_grants WHERE workspace_id=$1 AND agent_id=$7 AND expires_at>now())
       AND NOT EXISTS (SELECT 1 FROM mechane.managed_command_grants
         WHERE workspace_id=$1 AND agent_id=$7 AND access<>'{"restrictedCommandRevoked":true}'::jsonb)
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_wake_grants
         WHERE workspace_id=$1 AND session_id=$5 AND revoked_at IS NULL AND expires_at>now())
       AND NOT EXISTS (SELECT 1 FROM mechane.exo_wake_requests
         WHERE workspace_id=$1 AND session_id=$5 AND approved_at IS NULL AND expires_at>now())
       AND NOT EXISTS (SELECT 1 FROM mechane.review_client_pairs
         WHERE workspace_id=$1 AND session_id=$5 AND revoked_at IS NULL AND expires_at>now())
     FOR UPDATE OF a,s`,
    [workspaceId, principalId, sourceId, agentId, sessionId, grantId, managedAgentId],
  );
  if (!owned.rows.length) return;

  const scope = { workspaceId, principalId, isAdmin: false };
  await createManagedAgentStore(context).archive({ scope, id: managedAgentId });

  // User-named credentials stay with the owner. The credential store also protects references
  // still used by other commands in the workspace.
  if (
    !garmin ||
    garmin.reference !== exoGarminReference({ sourceId, grantId }) ||
    garmin.writer !== exoWriterReference({ sourceKind: input.sourceKind, sourceId, grantId })
  )
    return;
  const credentials = createCredentialStore(context, keyring);
  for (const reference of [garmin.reference, garmin.writer]) {
    await credentials.removeCredential({ workspaceId, principalId, reference });
  }
}
