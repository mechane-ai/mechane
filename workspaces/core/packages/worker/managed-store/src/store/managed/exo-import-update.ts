import { lockWorkspaceAuthority, readWorkspaceCredentialValues } from '@mechane/authority-store';
import type { CredentialKeyring, StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { exoGarminReference, ExoGarminKey, ExoGarminSettings, isExoSkill, RequestConflict } from '@mechane/protocol';
import type { ExoImportSourceKind, ExoImportTarget, ExecutionAccess } from '@mechane/protocol';
import { Record, Redacted, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { retireImportResources } from './exo-import-retirement.ts';
import { createExoWakeStore } from './exo-wakes.ts';
import { createInstalledCommandAccess, readWakeCommandDigest } from './installed-command-access.ts';

export type ImportUpdate = WorkspaceActor & {
  readonly batchId: string;
  readonly workspace: string;
  readonly agentId: string;
  readonly sourceId: string;
  readonly sourceKind: ExoImportSourceKind;
  readonly replaces: ExoImportTarget;
};

type Store = { readonly context: StoreContext; readonly keyring: CredentialKeyring };
type Installed = {
  readonly agentId: string;
  readonly sessionId: string;
  readonly grantId: string;
  readonly installed: boolean;
};

function changed(): never {
  throw new RequestConflict({ reason: 'The previous sync changed. Review the assignment again in exo.' });
}

// A replay after a lost install reply must resolve the same settings from the successor.
async function assignedSession(context: StoreContext, input: ImportUpdate): Promise<Installed> {
  const { workspaceId, principalId, batchId, sourceId, agentId, replaces } = input;
  if (workspaceId !== replaces.workspaceId) changed();
  await lockWorkspaceAuthority({ context, workspaceId, principalId, isOwnerRequired: true });
  const result = await context.client.query<Installed>(
    `SELECT s.agent_id AS "agentId",g.session_id AS "sessionId",g.id AS "grantId",i.session_id IS NOT NULL AS installed
     FROM mechane.exo_wake_grants g
     JOIN mechane.managed_sessions s ON (s.workspace_id,s.id,s.creator_id)=(g.workspace_id,g.session_id,g.issuer_id)
     LEFT JOIN mechane.exo_import_sessions i ON (i.workspace_id,i.principal_id,i.session_id,i.grant_id)=(g.workspace_id,g.issuer_id,g.session_id,g.id)
       AND (i.batch_id=$3 OR g.credential_revision=$3) AND (i.source_id,i.exo_agent_id)=($4,$5)
     WHERE g.workspace_id=$1 AND g.issuer_id=$2 AND g.pairing_purpose IS NULL AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
       AND s.archived_at IS NULL AND s.status<>'terminated'
       AND (i.session_id IS NOT NULL OR (g.session_id=$6 AND g.token_hash=$7))
     FOR UPDATE OF g`,
    [workspaceId, principalId, batchId, sourceId, agentId, replaces.sessionId, replaces.tokenHash],
  );
  const [session] = result.rows;
  if (!session || result.rows.length !== 1) changed();
  return session;
}

function garminSettings({
  input,
  session,
  access,
}: {
  readonly input: ImportUpdate;
  readonly session: Installed;
  readonly access: ExecutionAccess | null;
}) {
  const command = access?.restrictedCommand;
  const variables = access?.variables;
  if (
    !command ||
    !variables ||
    command.sessionId !== session.sessionId ||
    (command.exoWakeGrantId !== undefined && command.exoWakeGrantId !== session.grantId) ||
    variables['EXO_WORKSPACE'] !== input.workspace ||
    variables['EXO_SOURCE_ID'] !== input.sourceId ||
    variables['EXO_AGENT_ID'] !== input.agentId ||
    (variables['EXO_SOURCE_KIND'] !== undefined && variables['EXO_SOURCE_KIND'] !== 'protected-stream')
  )
    changed();

  const { GARMIN_PERSONAL_KEY: reference, EXO_ENROLLMENT_KEY: writer, ...other } = command.secrets;
  if (!reference || !writer || reference === writer || Record.keys(other).length !== 0) changed();
  // Before multi-source installs, sleep alone used an unqualified credential.
  const sleep = variables['GARMIN_SCHEMA'] === undefined && reference === 'garmin-personal';
  if (
    !sleep &&
    reference !== `garmin-${input.sourceId}-personal` &&
    reference !== exoGarminReference({ sourceId: input.sourceId, grantId: session.grantId })
  )
    changed();
  const schema = sleep ? 'garmin.sleep.v1' : variables['GARMIN_SCHEMA'];
  const ownerId = variables['GARMIN_OWNER_ID'];
  const settings = {
    schema,
    fromDate: variables['GARMIN_FROM_DATE'],
    timeZone: variables['GARMIN_TIME_ZONE'],
    ...(ownerId && { ownerId }),
  };
  if (
    schema !== input.replaces.garminSchema ||
    variables['GARMIN_THROUGH_DATE'] !== undefined ||
    !Schema.is(ExoGarminSettings)(settings)
  )
    changed();
  return { settings, reference, writer, pin: variables['GARMIN_KEY_SHA256'] };
}

async function savedGarmin({
  store,
  input,
  session,
}: {
  readonly store: Store;
  readonly input: ImportUpdate;
  readonly session: Installed;
}) {
  const { context, keyring } = store;
  const { workspaceId, principalId } = input;
  const access = await createInstalledCommandAccess(context, keyring).get({
    scope: { workspaceId, principalId, isAdmin: false },
    agentId: session.agentId,
    granteePrincipalId: principalId,
  });
  const { settings, reference, writer, pin } = garminSettings({ input, session, access });
  const values = await readWorkspaceCredentialValues(context, keyring, { workspaceId, references: [reference] });
  const value = values.get(reference);
  if (!value || !Schema.is(ExoGarminKey)(value)) changed();
  const fingerprint = createHash('sha256').update(Redacted.value(value)).digest('hex');
  if (pin !== undefined && pin !== fingerprint) changed();
  return { settings, value, fingerprint, reference, writer };
}

type Assignment = { readonly store: Store; readonly input: ImportUpdate };

async function readUpdate({ store, input }: Assignment) {
  const session = await assignedSession(store.context, input);
  const digest = await readWakeCommandDigest(store.context, { ...session, workspaceId: input.workspaceId });
  if (!session.installed && digest !== (input.replaces.commandDigest ?? null)) changed();
  if (input.sourceKind === 'protected-stream') {
    return { session, garmin: await savedGarmin({ store, input, session }) };
  }
  if (!isExoSkill(input.sourceKind) || digest !== null || input.replaces.garminSchema !== undefined) changed();
  return { session, garmin: null };
}

// Keep the decrypted value inside the transaction that installs the new, independently encrypted grant.
export async function reviewUpdate(assignment: Assignment) {
  const { garmin } = await readUpdate(assignment);
  return garmin && { settings: garmin.settings, fingerprint: garmin.fingerprint };
}

export async function retireUpdate({ store, input, access }: Assignment & { readonly access: ExecutionAccess | null }) {
  const { session, garmin } = await readUpdate({ store, input });
  if (session.installed) changed();
  const { context, keyring } = store;
  const { workspaceId, principalId } = input;
  if (garmin) {
    const { settings, fingerprint } = garmin;
    const next = access?.variables;
    if (
      !next ||
      next['GARMIN_KEY_SHA256'] !== fingerprint ||
      next['GARMIN_SCHEMA'] !== settings.schema ||
      next['GARMIN_FROM_DATE'] !== settings.fromDate ||
      next['GARMIN_TIME_ZONE'] !== settings.timeZone ||
      next['GARMIN_OWNER_ID'] !== settings.ownerId
    )
      changed();
    await createInstalledCommandAccess(context, keyring).set({
      scope: { workspaceId, principalId, isAdmin: false },
      agentId: session.agentId,
      granteePrincipalId: principalId,
      access: null,
    });
  }
  await createExoWakeStore(context).revoke({
    workspaceId,
    principalId,
    sessionId: session.sessionId,
    grantId: session.grantId,
  });
  await retireImportResources({ store, input, session, garmin });
  return garmin?.value;
}
