import { decryptCredential, ManagedStoreError, StoredText } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { BEARER_PURPOSE, credentialEndpoint } from './vault-credentials.ts';

const StoredBearer = Schema.Struct({
  id: StoredText,
  vault_id: StoredText,
  key_version: StoredText,
  nonce: StoredText,
  ciphertext: StoredText,
});

export type McpAuthorizationTarget = {
  readonly workspaceId: string;
  readonly agentId: string;
  readonly sessionId: string;
  readonly serverName: string;
  readonly serverUrl: string;
  readonly threadId?: string | undefined;
};

export async function resolveMcpAuthorization(
  context: StoreContext,
  keyring: CredentialKeyring,
  target: McpAuthorizationTarget,
) {
  const result = await context.client.query(
    `
    WITH session AS (
      SELECT s.agent_id,s.thread_id,s.oidc_issuer,s.oidc_subject,s.configuration,r.occurrence_id
      FROM mechane.managed_sessions s JOIN mechane.workspaces w ON w.id=s.workspace_id
      LEFT JOIN mechane.exo_run_authority r ON (r.workspace_id,r.session_id)=(s.workspace_id,s.id)
      WHERE s.workspace_id=$1 AND s.id=$3 AND s.archived_at IS NULL AND s.status<>'terminated'
        AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
        AND (r.session_id IS NULL OR (r.is_active AND s.agent_id=$2 AND ($6::text IS NULL OR s.thread_id=$6)))
    ), actor AS (
      SELECT configuration->'agent' AS definition FROM session WHERE agent_id=$2
      UNION ALL
      SELECT child FROM session CROSS JOIN LATERAL jsonb_array_elements(configuration#>'{agent,multiagent,agents}') child
      WHERE agent_id<>$2 AND configuration#>>'{agent,multiagent,type}'='coordinator' AND child->>'type'='agent' AND child->>'id'=$2
      UNION ALL
      SELECT child FROM session CROSS JOIN LATERAL jsonb_array_elements(configuration#>'{agent,multiagent,subagents,predefined_agents}') child
      WHERE agent_id<>$2 AND configuration#>>'{agent,multiagent,type}'='multiagent_20261001'
        AND configuration#>>'{agent,multiagent,subagents,type}'='enabled' AND child->>'type'='agent' AND child->>'id'=$2
    ), declared AS (
      SELECT server FROM actor CROSS JOIN LATERAL jsonb_array_elements(definition->'mcp_servers') server
      WHERE server->>'name'=$4 AND server->>'url'=$5 AND server->>'type'='url'
    )
    SELECT CASE WHEN matched.id IS NULL THEN NULL ELSE to_jsonb(matched) END AS credential,
      session.occurrence_id IS NOT NULL AS is_sealed_exo_run,
      CASE WHEN session.thread_id=$6 AND session.agent_id=$2 AND session.oidc_subject IS NOT NULL
           THEN jsonb_build_object('issuer',session.oidc_issuer,'subject',session.oidc_subject) END AS actor,
      jsonb_strip_nulls(jsonb_build_object('name',declared.server->'name','url',declared.server->'url','type','url',
        'auth',declared.server->'auth','agent_token_header',declared.server->'agent_token_header')) AS server
    FROM declared CROSS JOIN session
    LEFT JOIN LATERAL (
      SELECT c.id,c.vault_id,c.key_version,c.nonce,c.ciphertext
      FROM jsonb_array_elements_text(session.configuration->'vault_ids') WITH ORDINALITY AS attached(id,priority)
      JOIN mechane.managed_vaults v ON v.id=attached.id AND v.workspace_id=$1 AND v.archived_at IS NULL
      JOIN mechane.managed_vault_credentials c ON c.vault_id=v.id AND c.archived_at IS NULL AND c.mcp_server_url=$7
      WHERE c.exo_occurrence_id IS NOT DISTINCT FROM session.occurrence_id
        -- Tier credentials issued before occurrence binding are never ordinary vault credentials.
        AND (c.exo_occurrence_id IS NOT NULL OR NOT EXISTS (
          SELECT FROM mechane.exo_runs prior
          JOIN mechane.managed_deployments d ON (d.workspace_id,d.id)=(prior.workspace_id,prior.deployment_id)
          LEFT JOIN mechane.managed_sessions original ON (original.workspace_id,original.id)=(prior.workspace_id,prior.session_id)
          WHERE prior.workspace_id=$1 AND prior.sealed_revision IS NULL
            AND coalesce(original.configuration#>>'{vault_ids,0}',d.vault_ids[1])=v.id
        ))
      ORDER BY attached.priority LIMIT 1
    ) matched ON true
    WHERE (session.occurrence_id IS NULL OR matched.id IS NOT NULL)
    AND (NOT (declared.server ?| ARRAY['auth','agent_token_header']) OR EXISTS (
      SELECT 1 FROM mechane.managed_agents a JOIN mechane.managed_agent_versions revision
        ON revision.agent_id=a.id AND revision.version=a.version
      CROSS JOIN LATERAL jsonb_array_elements(revision.definition->'mcp_servers') live
      WHERE a.workspace_id=$1 AND a.id=$2 AND a.archived_at IS NULL AND live->>'type'='url'
        AND live->>'name'=$4 AND live->>'url'=$5 AND live->'auth' IS NOT DISTINCT FROM declared.server->'auth'
        AND live->'agent_token_header' IS NOT DISTINCT FROM declared.server->'agent_token_header'
    ))
    `,
    [
      target.workspaceId,
      target.agentId,
      target.sessionId,
      target.serverName,
      target.serverUrl,
      target.threadId ?? null,
      credentialEndpoint(target.serverUrl),
    ],
  );

  if (result.rowCount === 0) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Session not found');
  }

  return await decodeAuthorization({ row: result.rows[0], keyring, workspaceId: target.workspaceId });
}

type DecodeAuthorizationInput = {
  readonly row: unknown;
  readonly keyring: CredentialKeyring;
  readonly workspaceId: string;
};

async function decodeAuthorization({ row, keyring, workspaceId }: DecodeAuthorizationInput) {
  const {
    credential,
    actor,
    server,
    is_sealed_exo_run: isSealedExoRun,
  } = Schema.decodeUnknownSync(
    Schema.Struct({
      credential: Schema.NullOr(StoredBearer),
      is_sealed_exo_run: Schema.Boolean,
      actor: Schema.NullOr(Schema.Struct({ issuer: StoredText, subject: StoredText })),
      server: Schema.Record(StoredText, Schema.Unknown),
    }),
  )(row);

  if (credential === null) {
    return { token: null, actor, server, isSealedExoRun };
  }

  const reference = JSON.stringify([credential.vault_id, credential.id]);

  const token = await decryptCredential({ purpose: BEARER_PURPOSE, workspaceId, reference }, keyring, {
    keyVersion: credential.key_version,
    nonce: credential.nonce,
    ciphertext: credential.ciphertext,
  });

  return { token, actor, server, isSealedExoRun };
}
