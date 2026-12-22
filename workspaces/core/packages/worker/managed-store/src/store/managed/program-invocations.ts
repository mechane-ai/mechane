import { decryptCredential, encryptCredential } from '@mechane/authority-store';
import type { CredentialKeyring } from '@mechane/authority-store';
import { ProgramOutput, ProgramRun, ProgramRunList, RequestConflict } from '@mechane/protocol';
import { Redacted, Schema } from 'effect';
import type { ProgramAgent, ProgramOperation, ProgramTarget } from './program-access.ts';
import { execution } from './program-permissions.ts';
import type { LiveRequest } from './program-permissions.ts';
import { requireProgram, selectedRevision } from './program-revisions.ts';

type Store<Target> = ProgramOperation<Target> & { readonly keyring: CredentialKeyring };
type TestTarget = ProgramTarget & { readonly mode: 'test'; readonly runId: string; readonly expectedDigest: string };
type LiveTarget = LiveRequest & ProgramAgent & { readonly mode: 'live' };
type BoundRun = LiveTarget & { readonly grantId: string };
type Revision = { readonly revision: string; readonly inputDigest: string };
type Invocation = (BoundRun | TestTarget) & Revision;
export type TestInvocation = TestTarget & Revision;
type Result = { readonly output: ProgramOutput; readonly error: 'execution_failed' | null };
export type Completion = (LiveTarget | TestTarget) & Revision & Result;
type InvocationInput = Store<Invocation>;
type CompletionInput = Store<Invocation & Result>;

const consecutiveFailureLimit = 3;

const Envelope = Schema.Struct({
  keyVersion: Schema.NonEmptyString,
  nonce: Schema.NonEmptyString,
  ciphertext: Schema.NonEmptyString,
});
type Pin = {
  readonly revision: string | null;
  readonly agent_id: string;
  readonly name: string;
  readonly grant_id: string;
};

function mismatch() {
  return new RequestConflict({ reason: 'The program run does not match the recorded invocation.' });
}

function invocationGrant(target: Invocation) {
  if (target.mode === 'test') return null;

  return target.grantId;
}

function expectedDigest(target: Invocation) {
  if (target.mode === 'live') return null;

  return target.expectedDigest;
}

function runKey({ workspaceId, agentId, name, mode, runId }: TestTarget | BoundRun) {
  return [workspaceId, agentId, name, mode, runId];
}

function outputIdentity(target: Invocation) {
  const { inputDigest, revision, workspaceId } = target;
  const grant = invocationGrant(target);

  // The envelope includes the batch slot occupied by earlier invocations.
  const reference = JSON.stringify([...runKey(target), grant, null, inputDigest, revision]);

  return { workspaceId, purpose: 'mechane.program.output.v1', reference };
}

async function recordRun({ context, target }: ProgramOperation<Invocation>) {
  const grant = invocationGrant(target);

  await context.client.query(
    `INSERT INTO mechane.program_runs(workspace_id,agent_id,name,mode,run_id,grant_id,revision)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [...runKey(target), grant, target.revision],
  );
}

export async function pinRevision({ context, keyring, target }: Store<LiveRequest>) {
  const { agentId, principalId, grantId, activeRevision } = await execution({ context, target });
  const run = { ...target, agentId, principalId, grantId, mode: 'live' } as const;

  // The workspace lock serializes claims even when a retry names a different program or grant.
  await recordRun({ context, target: { ...run, revision: activeRevision } });

  const pinned = await context.client.query<Pin>(
    `SELECT agent_id,name,grant_id,revision FROM mechane.program_runs
     WHERE workspace_id=$1 AND run_id=$2 AND mode='live'`,
    [target.workspaceId, target.runId],
  );

  const pin = pinned.rows[0];

  if (pinned.rows.length !== 1 || pin === undefined || pin.revision === null) throw mismatch();

  if (pin.agent_id !== agentId || pin.name !== target.name || pin.grant_id !== grantId) throw mismatch();

  const attempt = { ...run, revision: pin.revision };
  const revision = await selectedRevision({ context, target: attempt });

  if (!revision.tested) throw mismatch();

  const receipt = await beginInvocation({ context, keyring, target: attempt });

  return { agentId, principalId, revision, receipt };
}

export async function listInvocations({ context, target }: ProgramOperation<ProgramTarget>) {
  await requireProgram({ context, target });
  const result = await context.client.query(
    `SELECT i.run_id,i.batch_id,i.input_digest,r.revision,i.mode,i.started_at,i.finished_at,i.error,NULL AS output
     FROM mechane.program_invocations i JOIN mechane.program_runs r USING(workspace_id,agent_id,name,mode,run_id)
     WHERE i.workspace_id=$1 AND i.agent_id=$2 AND i.name=$3 ORDER BY i.started_at DESC,i.id LIMIT 100`,
    [target.workspaceId, target.agentId, target.name],
  );
  const history = Schema.decodeUnknownSync(ProgramRunList)({ runs: result.rows });

  return history.runs;
}

async function readReceipt({ context, keyring, target }: InvocationInput) {
  const result = await context.client.query(
    `SELECT i.run_id,i.batch_id,i.input_digest,r.revision,i.mode,i.started_at,i.finished_at,i.error,i.encrypted_output
     FROM mechane.program_invocations i JOIN mechane.program_runs r USING(workspace_id,agent_id,name,mode,run_id)
     WHERE i.workspace_id=$1 AND i.agent_id=$2 AND i.name=$3 AND i.mode=$4 AND i.run_id=$5
       AND i.batch_id IS NULL AND i.expected_digest IS NOT DISTINCT FROM $6 AND i.input_digest=$7 AND r.revision=$8
       AND r.grant_id IS NOT DISTINCT FROM $9`,
    [...runKey(target), expectedDigest(target), target.inputDigest, target.revision, invocationGrant(target)],
  );

  const row = result.rows[0];
  if (row === undefined) throw mismatch();
  const { encrypted_output: encrypted, ...metadata } = row;

  if (encrypted === null) {
    if (target.mode === 'live' && metadata.finished_at !== null && metadata.error === null) throw mismatch();

    return Schema.decodeUnknownSync(ProgramRun)({ ...metadata, output: null });
  }

  const envelope = Schema.decodeUnknownSync(Envelope)(encrypted);
  const decrypted = await decryptCredential(outputIdentity(target), keyring, envelope);
  const output = Schema.decodeUnknownSync(Schema.fromJsonString(ProgramOutput))(Redacted.value(decrypted));

  return Schema.decodeUnknownSync(ProgramRun)({ ...metadata, output });
}

export async function beginInvocation({ context, keyring, target }: InvocationInput) {
  if (target.mode === 'test') {
    await selectedRevision({ context, target });
    await recordRun({ context, target });
  }

  await context.client.query(
    `INSERT INTO mechane.program_invocations(workspace_id,agent_id,name,mode,run_id,expected_digest,input_digest)
     SELECT workspace_id,agent_id,name,mode,run_id,$6,$7 FROM mechane.program_runs
     WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND mode=$4 AND run_id=$5 AND revision=$8
     ON CONFLICT DO NOTHING`,
    [...runKey(target), expectedDigest(target), target.inputDigest, target.revision],
  );

  return await readReceipt({ context, keyring, target });
}

async function sealOutput({ keyring, target }: Pick<CompletionInput, 'keyring' | 'target'>) {
  if (target.mode === 'test' || target.error !== null) return null;
  const output = Schema.encodeSync(Schema.fromJsonString(ProgramOutput))(target.output);
  const envelope = await encryptCredential(outputIdentity(target), keyring, Redacted.make(output));

  return JSON.stringify(envelope);
}

async function disableFailingRevision({ context, target }: ProgramOperation<Invocation & Result>) {
  await context.client.query(
    `UPDATE mechane.programs p SET active_revision=NULL,updated_at=clock_timestamp()
     WHERE p.workspace_id=$1 AND p.agent_id=$2 AND p.name=$3 AND p.active_revision=$4
       AND (SELECT count(recent.error) FROM (
         SELECT i.error FROM mechane.program_invocations i
         JOIN mechane.program_runs r USING(workspace_id,agent_id,name,mode,run_id)
         WHERE i.workspace_id=$1 AND i.agent_id=$2 AND i.name=$3 AND i.mode='live'
           AND r.revision=$4 AND i.started_at>=p.updated_at AND i.finished_at IS NOT NULL
         ORDER BY i.finished_at DESC,i.id LIMIT $5
       ) recent)=$5`,
    [target.workspaceId, target.agentId, target.name, target.revision, consecutiveFailureLimit],
  );
}

export async function finishInvocation({ context, keyring, target }: CompletionInput) {
  const encrypted = await sealOutput({ keyring, target });

  const completion = await context.client.query(
    `UPDATE mechane.program_invocations SET finished_at=clock_timestamp(),error=$8,encrypted_output=$9::jsonb
     WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND mode=$4 AND run_id=$5
       AND batch_id IS NULL AND expected_digest IS NOT DISTINCT FROM $6 AND input_digest=$7 AND finished_at IS NULL`,
    [...runKey(target), expectedDigest(target), target.inputDigest, target.error, encrypted],
  );

  const result = await readReceipt({ context, keyring, target });

  if (completion.rowCount === 1 && target.mode === 'live' && target.error !== null) {
    await disableFailingRevision({ context, target });
  }

  return result;
}

export async function finishLive({ context, keyring, target }: Store<LiveTarget & Revision & Result>) {
  const { agentId, principalId, grantId } = await execution({ context, target });

  if (agentId !== target.agentId || principalId !== target.principalId) throw mismatch();

  return await finishInvocation({ context, keyring, target: { ...target, grantId } });
}
