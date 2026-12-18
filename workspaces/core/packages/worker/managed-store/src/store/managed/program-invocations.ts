import { decryptCredential, encryptCredential } from '@mechane/authority-store';
import type { CredentialKeyring } from '@mechane/authority-store';
import { ProgramOutput, ProgramRevisionId, ProgramRun, ProgramRunList, RequestConflict } from '@mechane/protocol';
import { Option, Redacted, Schema } from 'effect';
import type { LiveProgram, ProgramOperation, ProgramTarget } from './program-access.ts';
import { findProgram, requireProgram, selectedRevision } from './program-revisions.ts';

type LiveRun = LiveProgram & { readonly mode: 'live' };
type Live = LiveRun & { readonly batchId: string };
type Test = ProgramTarget & { readonly mode: 'test'; readonly runId: string; readonly batchId: null };
export type Invocation = (Live | Test) & { readonly revision: string; readonly inputDigest: string };
export type Completion = Invocation & { readonly output: ProgramOutput; readonly error: 'execution_failed' | null };

type RecordRunInput = ProgramOperation<LiveRun | Test> & { readonly revision: string | null };
type InvocationInput = ProgramOperation<Invocation> & { readonly keyring: CredentialKeyring };
type CompletionInput = ProgramOperation<Completion> & { readonly keyring: CredentialKeyring };

const consecutiveFailureLimit = 3;

const Envelope = Schema.Struct({
  keyVersion: Schema.NonEmptyString,
  nonce: Schema.NonEmptyString,
  ciphertext: Schema.NonEmptyString,
});
const Pin = Schema.Struct({ revision: Schema.NullOr(ProgramRevisionId) });

function mismatch() {
  return new RequestConflict({ reason: 'The program run does not match the recorded invocation.' });
}

function grantId(target: LiveRun | Test) {
  if (target.mode === 'test') return null;
  return target.live.grantId;
}

function runKey({ workspaceId, agentId, name, mode, runId }: LiveRun | Test) {
  return [workspaceId, agentId, name, mode, runId];
}

function outputIdentity(target: Invocation) {
  const { batchId, inputDigest, revision, workspaceId } = target;
  const reference = JSON.stringify([...runKey(target), grantId(target), batchId, inputDigest, revision]);

  return { workspaceId, purpose: 'mechane.program.output.v1', reference };
}

async function recordRun({ context, target, revision }: RecordRunInput) {
  const grant = grantId(target);
  const key = runKey(target);

  await context.client.query(
    `INSERT INTO mechane.program_runs(workspace_id,agent_id,name,mode,run_id,grant_id,revision)
     VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
    [...key, grant, revision],
  );

  const result = await context.client.query(
    `SELECT revision FROM mechane.program_runs WHERE workspace_id=$1 AND agent_id=$2 AND name=$3
       AND mode=$4 AND run_id=$5 AND grant_id IS NOT DISTINCT FROM $6`,
    [...key, grant],
  );
  if (result.rows.length === 0) throw mismatch();

  return Schema.decodeUnknownSync(Pin)(result.rows[0]);
}

export async function pinRevision({ context, target }: ProgramOperation<LiveProgram>) {
  const current = await findProgram({ context, target });
  const active = current?.activeRevision ?? Option.none();

  // Even an absent program is pinned so later batches cannot adopt a mid-run activation.
  const pin = await recordRun({ context, target: { ...target, mode: 'live' }, revision: Option.getOrNull(active) });

  if (pin.revision === null) return null;

  return await selectedRevision({ context, target: { ...target, revision: pin.revision } });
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

async function receipt({ context, keyring, target }: InvocationInput) {
  const result = await context.client.query(
    `SELECT i.run_id,i.batch_id,i.input_digest,r.revision,i.mode,i.started_at,i.finished_at,i.error,i.encrypted_output
     FROM mechane.program_invocations i JOIN mechane.program_runs r USING(workspace_id,agent_id,name,mode,run_id)
     WHERE i.workspace_id=$1 AND i.agent_id=$2 AND i.name=$3 AND i.mode=$4 AND i.run_id=$5
       AND i.batch_id IS NOT DISTINCT FROM $6 AND i.input_digest=$7 AND r.revision=$8
       AND r.grant_id IS NOT DISTINCT FROM $9`,
    [...runKey(target), target.batchId, target.inputDigest, target.revision, grantId(target)],
  );

  const row = result.rows[0];
  if (row === undefined) throw mismatch();
  const { encrypted_output: encrypted, ...metadata } = row;

  if (encrypted === null) return Schema.decodeUnknownSync(ProgramRun)({ ...metadata, output: null });

  const envelope = Schema.decodeUnknownSync(Envelope)(encrypted);
  const decrypted = await decryptCredential(outputIdentity(target), keyring, envelope);
  const output = Schema.decodeUnknownSync(Schema.fromJsonString(ProgramOutput))(Redacted.value(decrypted));

  return Schema.decodeUnknownSync(ProgramRun)({ ...metadata, output });
}

export async function beginInvocation({ context, keyring, target }: InvocationInput) {
  if (target.mode === 'test') {
    await selectedRevision({ context, target });
    await recordRun({ context, target, revision: target.revision });
  }

  await context.client.query(
    `INSERT INTO mechane.program_invocations(workspace_id,agent_id,name,mode,run_id,batch_id,input_digest)
     SELECT workspace_id,agent_id,name,mode,run_id,$6,$7 FROM mechane.program_runs
     WHERE workspace_id=$1 AND agent_id=$2 AND name=$3 AND mode=$4 AND run_id=$5 AND revision=$8
     ON CONFLICT DO NOTHING`,
    [...runKey(target), target.batchId, target.inputDigest, target.revision],
  );

  return await receipt({ context, keyring, target });
}

async function sealOutput({ keyring, target }: Pick<CompletionInput, 'keyring' | 'target'>) {
  if (target.mode === 'test' || target.error !== null) return null;
  const output = Schema.encodeSync(Schema.fromJsonString(ProgramOutput))(target.output);
  const envelope = await encryptCredential(outputIdentity(target), keyring, Redacted.make(output));

  return JSON.stringify(envelope);
}

async function disableFailingRevision({ context, target }: ProgramOperation<Completion>) {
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
       AND batch_id IS NOT DISTINCT FROM $6 AND input_digest=$7 AND finished_at IS NULL`,
    [...runKey(target), target.batchId, target.inputDigest, target.error, encrypted],
  );

  const result = await receipt({ context, keyring, target });

  if (completion.rowCount === 1 && target.mode === 'live' && target.error !== null) {
    await disableFailingRevision({ context, target });
  }

  return result;
}
