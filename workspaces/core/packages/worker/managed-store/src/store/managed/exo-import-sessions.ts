import { createWorkspaceRecords, lockWorkspaceAuthority } from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid } from '@mechane/protocol';
import type { ExoImportSourceKind } from '@mechane/protocol';
import { ManagedAgentId, ManagedSessionId, RecordId } from '@mechane/records';
import { Schema } from 'effect';
import { createManagedAgentStore } from './agents.ts';
import { createManagedEnvironmentStore } from './environments.ts';
import { createManagedFileStore } from './files.ts';
import { createSession } from './session-create.ts';

type ImportTarget = WorkspaceActor & {
  readonly batchId: string;
  readonly sourceKind: ExoImportSourceKind;
  readonly sourceId: string;
  readonly agentId: string;
  readonly fingerprint: string;
  readonly mountPath: string;
  readonly renewSessionId: string | null;
};

type AgentInput = Parameters<ReturnType<typeof createManagedAgentStore>['create']>[0];
type EnvironmentInput = Parameters<ReturnType<typeof createManagedEnvironmentStore>['create']>[0];
type FileInput = Parameters<ReturnType<typeof createManagedFileStore>['create']>[0];

type ImportInstallation = {
  readonly target: ImportTarget;
  readonly agent: Omit<AgentInput, 'scope'>;
  readonly environment: Omit<EnvironmentInput, 'scope'>;
  readonly file: Omit<FileInput, 'scope' | 'scopeId'>;
  readonly title: string;
};

const Installation = Schema.Struct({
  managedAgentId: ManagedAgentId,
  sessionId: ManagedSessionId,
  grantId: RecordId,
  fileId: Schema.NonEmptyString,
});

type Installation = typeof Installation.Type;
type InstallationRow = Installation & { readonly isCurrent: boolean | null };

type ImportSessionStore = {
  readonly find: (target: ImportTarget) => Promise<Installation | null>;
  readonly ensure: (input: ImportInstallation) => Promise<Installation>;
};

async function authorize(context: StoreContext, target: ImportTarget): Promise<ManagedScope> {
  const { workspaceId, principalId } = target;

  await lockWorkspaceAuthority({ context, workspaceId, principalId, isOwnerRequired: true });

  const policy = await createWorkspaceRecords(context).getRuntimePolicy({ workspaceId });

  if (policy === null || policy.isSuspended || !policy.hasSandboxes || policy.machines < 1) {
    throw new RequestInvalid({ reason: 'Choose an active workspace with sandbox capacity for the import' });
  }

  return { workspaceId, principalId, isAdmin: true };
}

async function findInstallation(context: StoreContext, target: ImportTarget): Promise<Installation | null> {
  // Renew the exact session. A new approval can reuse the same writer across batches.
  // Only older Gmail installs have a null batch, with a dedicated writer per approval.
  const result = await context.client.query<InstallationRow>(
    `SELECT s.agent_id AS "managedAgentId", i.session_id AS "sessionId", i.grant_id AS "grantId", i.file_id AS "fileId",
       s.creator_id=i.principal_id AND s.archived_at IS NULL AND s.status<>'terminated'
       AND f.creator_id=i.principal_id AND f.deleted_at IS NULL AND f.sha256=$5
       AND jsonb_array_length(s.configuration->'resources')=1
       AND s.configuration #>> '{resources,0,file_id}'=i.file_id
       AND s.configuration #>> '{resources,0,mount_path}'=$6 AS "isCurrent"
     FROM mechane.exo_import_sessions i
     JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(i.workspace_id,i.session_id)
     JOIN mechane.managed_files f ON (f.workspace_id,f.id)=(i.workspace_id,i.file_id)
     WHERE i.workspace_id=$1 AND i.principal_id=$2 AND i.source_id=$3 AND i.exo_agent_id=$4
       AND (i.session_id=$7 OR ($7::text IS NULL AND (i.batch_id=$8 OR ($9::boolean AND i.batch_id IS NULL))))
     FOR SHARE OF s,f`,
    [
      target.workspaceId,
      target.principalId,
      target.sourceId,
      target.agentId,
      target.fingerprint,
      target.mountPath,
      target.renewSessionId,
      target.batchId,
      target.sourceKind === 'gmail',
    ],
  );

  const row = result.rows[0];

  if (row === undefined && target.renewSessionId === null) {
    return null;
  }

  if (row?.isCurrent !== true || result.rows.length !== 1) {
    throw new RequestConflict({ reason: 'The installed session or its approved program has changed' });
  }

  return Schema.decodeUnknownSync(Installation)(row);
}

async function provision(
  context: StoreContext,
  keyring: CredentialKeyring,
  input: ImportInstallation,
  scope: ManagedScope,
) {
  const { target } = input;

  if (input.file.sha256 !== target.fingerprint) {
    throw new RequestInvalid({ reason: 'The import program does not match its approved digest' });
  }

  const file = await createManagedFileStore(context).create({ ...input.file, scope });
  const installed = await createManagedEnvironmentStore(context).create({ ...input.environment, scope });
  const agent = await createManagedAgentStore(context).create({ ...input.agent, scope });
  const managedAgentId = Schema.decodeUnknownSync(ManagedAgentId)(agent['id']);

  const session = await createSession(context, keyring, {
    scope,
    agentId: managedAgentId,
    environmentId: installed.id,
    configuration: {
      title: input.title,
      resources: [{ type: 'file', file_id: file.id, mount_path: target.mountPath }],
    },
  });

  const sessionId = Schema.decodeUnknownSync(ManagedSessionId)(session['id']);

  const result = await context.client.query<Pick<Installation, 'grantId'>>(
    `INSERT INTO mechane.exo_import_sessions (workspace_id,principal_id,source_id,exo_agent_id,session_id,file_id,batch_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING grant_id AS "grantId"`,
    [scope.workspaceId, scope.principalId, target.sourceId, target.agentId, sessionId, file.id, target.batchId],
  );

  return Schema.decodeUnknownSync(Installation)({
    managedAgentId,
    sessionId,
    grantId: result.rows[0]?.grantId,
    fileId: file.id,
  });
}

export function createExoImportSessionStore(context: StoreContext, keyring: CredentialKeyring): ImportSessionStore {
  return {
    find: (target) =>
      context.atomic(async (transaction) => {
        await authorize(transaction, target);

        return await findInstallation(transaction, target);
      }),
    ensure: (input) =>
      context.atomic(async (transaction) => {
        const scope = await authorize(transaction, input.target);
        const existing = await findInstallation(transaction, input.target);

        if (existing !== null) {
          return existing;
        }

        return await provision(transaction, keyring, input, scope);
      }),
  };
}
