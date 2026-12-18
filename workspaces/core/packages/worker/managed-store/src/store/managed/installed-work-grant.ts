import { ManagedStoreError } from '@mechane/authority-store';
import type { StoreContext, CredentialKeyring } from '@mechane/authority-store';
import { KeyUnrecognized } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { resolveSkill } from './exo-skill-access.ts';
import { digestWorkToken } from './work-records.ts';

type Credential = {
  readonly token: string;
  readonly sessionId: string;
  readonly access: 'observe' | 'tool' | 'checkpoint';
};

type Grant = {
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly environmentId: string;
  readonly agentId: string;
  readonly hasSkill: boolean;
  readonly workId: string;
  readonly generation: number;
};

export async function authorizeInstalledWork(context: StoreContext, credential: Credential): Promise<Grant | null> {
  const digest = digestWorkToken(credential.token);

  const result = await context.client.query<Grant>(
    `UPDATE mechane.managed_work w SET effects_exposed=w.effects_exposed OR $3 IN ('tool','checkpoint')
       FROM mechane.managed_installed_allocations a, mechane.managed_sessions s,
            mechane.managed_environments e
      WHERE w.token_hash=$1 AND w.session_id=$2 AND w.installation_owned AND w.state='active'
        AND w.lease_until>clock_timestamp()
        AND (e.workspace_id,e.id)=(w.workspace_id,w.environment_id) AND e.is_installed
        AND (a.workspace_id,a.environment_id,a.session_id,a.work_id,a.lease_id)=
            (w.workspace_id,w.environment_id,w.session_id,w.id,w.lease_id)
        AND a.release_started_at IS NULL AND a.released_at IS NULL
        AND (s.workspace_id,s.environment_id,s.id)=(a.workspace_id,a.environment_id,a.session_id)
        AND s.archived_at IS NULL AND s.status<>'terminated'
        AND CASE $3
          WHEN 'observe' THEN true
          WHEN 'checkpoint' THEN mechane.workspace_allows_worker_effect(w.workspace_id,true)
          ELSE mechane.workspace_allows_session_effect(w.workspace_id,true,w.session_id) END
      RETURNING a.workspace_id AS "workspaceId",a.environment_id AS "environmentId",a.session_id AS "sessionId",
                a.work_id AS "workId",a.generation::float8 AS generation,s.agent_id AS "agentId",
                EXISTS (SELECT 1 FROM mechane.exo_import_sessions i
                         WHERE (i.workspace_id,i.session_id)=(s.workspace_id,s.id)
                           AND i.skill_access IS NOT NULL) AS "hasSkill"`,
    [digest, credential.sessionId, credential.access],
  );

  return result.rows[0] ?? null;
}

export async function authorizeCommand({
  transaction,
  keyring,
  input,
  isDirect,
}: {
  readonly transaction: StoreContext;
  readonly keyring: CredentialKeyring;
  readonly input: Pick<Credential, 'sessionId' | 'token'>;
  readonly isDirect: boolean;
}) {
  const allocation = await authorizeInstalledWork(transaction, { ...input, access: 'tool' });

  if (allocation === null) {
    throw new ManagedStoreError(
      HttpStatusCode.Forbidden,
      'The workspace or worker lease does not allow this sandbox command',
    );
  }

  const { workspaceId, agentId, sessionId } = allocation;

  const identity = { MECHANE_WORKSPACE_ID: workspaceId, MECHANE_AGENT_ID: agentId, MECHANE_SESSION_ID: sessionId };

  if (!allocation.hasSkill) return { workspaceId, sessionId, identity, skill: null };
  if (isDirect) throw new KeyUnrecognized({});
  const skill = await resolveSkill({
    context: transaction,
    keyring,
    target: { workspaceId, sessionId, managedAgentId: agentId },
  });
  if (!skill) throw new KeyUnrecognized({});
  return { workspaceId, sessionId, identity, skill };
}
