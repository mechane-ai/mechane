import { decryptCredential, encryptCredential } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { ExoSkillKind, KeyUnrecognized, RequestConflict } from '@mechane/protocol';
import type { CredentialValue } from '@mechane/protocol';
import { RecordId, SHA256_DIGEST_PATTERN } from '@mechane/records';
import { Schema } from 'effect';
import { randomUUID } from 'node:crypto';

const origin = 'mechane.exo.skill.v1';

const Binding = Schema.Struct({
  sourceKind: ExoSkillKind,
  workspace: Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9-]{0,62}$/u)),
  programDigest: Schema.String.check(Schema.isPattern(SHA256_DIGEST_PATTERN)),
  agentSessionId: RecordId,
});
const Stored = Schema.Struct({
  ...Binding.fields,
  keyVersion: Schema.NonEmptyString,
  nonce: Schema.NonEmptyString,
  ciphertext: Schema.NonEmptyString,
});
type Location = { readonly workspaceId: string; readonly sessionId: string };
type Store = { readonly context: StoreContext; readonly keyring: CredentialKeyring };
type Identity = Location & { readonly grantId: string; readonly sourceId: string; readonly agentId: string };
export type SkillInstallation = Omit<typeof Binding.Type, 'agentSessionId'> & Pick<Identity, 'sourceId' | 'agentId'>;
type Install = Identity &
  SkillInstallation & {
    readonly enrollment: CredentialValue;
    readonly isRenewal: boolean;
    readonly managedAgentId: string;
    readonly principalId: string;
  };
type SkillTarget = Location &
  ({ readonly managedAgentId: string } | { readonly grantId: string; readonly credentialRevision: string });

// A credential stays with the reviewed session. It cannot be attached to another shell as a workspace secret.
function identity({ target, binding }: { readonly target: Identity; readonly binding: typeof Binding.Type }) {
  const { workspaceId, sessionId, grantId, sourceId, agentId } = target;
  const { workspace, sourceKind, programDigest, agentSessionId } = binding;
  return {
    workspaceId,
    purpose: origin,
    reference: JSON.stringify([
      sessionId,
      grantId,
      sourceId,
      agentId,
      workspace,
      sourceKind,
      programDigest,
      agentSessionId,
    ]),
  };
}

export async function installSkill({ context, keyring, input }: Store & { readonly input: Install }) {
  const { workspaceId, sessionId, grantId, sourceId, agentId, principalId, managedAgentId, isRenewal } = input;
  const binding = Schema.decodeUnknownSync(Binding)({
    sourceKind: input.sourceKind,
    workspace: input.workspace,
    programDigest: input.programDigest,
    agentSessionId: randomUUID(),
  });
  const encrypted = await encryptCredential(identity({ target: input, binding }), keyring, input.enrollment);
  const updated = await context.client.query(
    `UPDATE mechane.exo_import_sessions i SET skill_access=$8::jsonb FROM mechane.managed_sessions s,mechane.managed_files f
 WHERE (i.workspace_id,i.session_id,i.grant_id,i.source_id,i.exo_agent_id,i.principal_id)=($1,$2,$3,$4,$5,$6)
   AND (s.workspace_id,s.id,s.agent_id)=(i.workspace_id,i.session_id,$7)
   AND (f.workspace_id,f.id,f.creator_id)=(i.workspace_id,i.file_id,i.principal_id)
   AND f.deleted_at IS NULL AND 'sha256:'||f.sha256=$9
   AND s.configuration #>> '{resources,0,file_id}'=i.file_id
   AND s.configuration #>> '{resources,0,mount_path}'='/workspace/agent.mjs'
   AND CASE WHEN $10::boolean THEN i.skill_access->>'sourceKind'=$11 AND i.skill_access->>'workspace'=$12
         AND i.skill_access->>'programDigest'=$9 ELSE i.skill_access IS NULL END`,
    [
      workspaceId,
      sessionId,
      grantId,
      sourceId,
      agentId,
      principalId,
      managedAgentId,
      JSON.stringify({ ...binding, ...encrypted }),
      binding.programDigest,
      isRenewal,
      binding.sourceKind,
      binding.workspace,
    ],
  );
  if (updated.rowCount !== 1)
    throw new RequestConflict({ reason: 'Review the dedicated exo agent and its pinned program again.' });
}

type ActiveSkill = Identity & {
  readonly access: unknown;
  readonly active: boolean;
  readonly principalId: string;
  readonly managedAgentId: string;
  readonly creatorId: string;
};

async function readSkill(context: StoreContext, target: SkillTarget) {
  const { workspaceId, sessionId } = target;
  const result = await context.client.query<ActiveSkill>(
    `SELECT i.workspace_id AS "workspaceId",i.session_id AS "sessionId",i.grant_id AS "grantId",
   i.source_id AS "sourceId",i.exo_agent_id AS "agentId",i.skill_access AS access,
   i.principal_id AS "principalId",s.agent_id AS "managedAgentId",a.creator_id AS "creatorId",
   (g.revoked_at IS NULL AND g.expires_at>clock_timestamp() AND g.command_digest IS NULL
    AND g.issuer_id=i.principal_id AND m.role='owner' AND s.creator_id=i.principal_id
    AND s.archived_at IS NULL AND s.status<>'terminated' AND s.child_runtime_mech_ids='{}'::jsonb
    AND a.archived_at IS NULL AND a.runtime_id=s.runtime_mech_id
    AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
    AND f.deleted_at IS NULL AND 'sha256:'||f.sha256=i.skill_access->>'programDigest'
    AND s.configuration #>> '{resources,0,file_id}'=i.file_id AND jsonb_array_length(s.configuration->'resources')=1
    AND s.configuration #>> '{resources,0,mount_path}'='/workspace/agent.mjs'
    AND ($3::text IS NULL OR s.agent_id=$3)
    AND ($4::uuid IS NULL OR (g.id=$4 AND coalesce(g.credential_revision,g.id)=$5))) AS active
  FROM mechane.exo_import_sessions i
  LEFT JOIN mechane.exo_wake_grants g ON (g.workspace_id,g.session_id,g.id)=(i.workspace_id,i.session_id,i.grant_id)
  LEFT JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(i.workspace_id,i.session_id)
  LEFT JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(s.workspace_id,s.agent_id)
  LEFT JOIN mechane.managed_files f ON (f.workspace_id,f.id)=(i.workspace_id,i.file_id)
  LEFT JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(i.workspace_id,i.principal_id)
  LEFT JOIN mechane.workspaces w ON w.id=i.workspace_id
  WHERE i.workspace_id=$1 AND i.session_id=$2 AND i.skill_access IS NOT NULL`,
    [
      workspaceId,
      sessionId,
      'managedAgentId' in target ? target.managedAgentId : null,
      'grantId' in target ? target.grantId : null,
      'credentialRevision' in target ? target.credentialRevision : null,
    ],
  );
  return result.rows[0];
}

export async function programSkill(context: StoreContext, target: SkillTarget) {
  const row = await readSkill(context, target);
  if (!row?.active || row.creatorId !== row.principalId) return null;
  const access = Schema.decodeUnknownSync(Stored)(row.access);
  if (access.sourceKind !== 'todoist') return null;

  return { principalId: row.principalId, agentId: row.managedAgentId, sourceId: row.sourceId };
}

export async function resolveSkill({ context, keyring, target }: Store & { readonly target: SkillTarget }) {
  const row = await readSkill(context, target);
  if (!row) return null;
  if (!row.active) throw new KeyUnrecognized({});
  const access = Schema.decodeUnknownSync(Stored)(row.access);
  const secret = await decryptCredential(identity({ target: row, binding: access }), keyring, access);
  return {
    sourceKind: access.sourceKind,
    managedAgentId: row.managedAgentId,
    secret,
    variables: {
      EXO_SOURCE_KIND: access.sourceKind,
      EXO_AGENT_ID: row.agentId,
      EXO_SOURCE_ID: row.sourceId,
      EXO_WORKSPACE: access.workspace,
      EXO_AGENT_SESSION: access.agentSessionId,
      EXO_IMPORTER_SHA256: access.programDigest.slice('sha256:'.length),
    },
  };
}
