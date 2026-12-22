import { lockWorkspace, StoredText } from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid, ServiceUnavailable } from '@mechane/protocol';
import { Schema } from 'effect';
import { loadAgent } from './agent-lookup.ts';
import { createManagedDeploymentStore } from './deployments.ts';
import { exoRunDigest } from './exo-run-digest.ts';
import { prepareTier } from './exo-run-tier.ts';
import type { ExoRunStart, StartInput } from './exo-run-tier.ts';
import { lockSealedCredential } from './exo-wakes.ts';

const StoredRun = Schema.Struct({
  run_id: StoredText,
  grant_id: StoredText,
  sealed_revision: Schema.NullOr(StoredText),
  request_digest: Schema.NullOr(StoredText),
  is_running: Schema.Boolean,
  deployment_id: StoredText,
  deployment_run_id: StoredText,
  session_id: StoredText,
  sealed_digest: StoredText,
});

type ExoRunReceipt = {
  readonly scope: ManagedScope;
  readonly sessionId: string;
  readonly deploymentId: string;
  readonly deploymentRunId: string;
  readonly sealedDigest: string;
  readonly isReplayed: boolean;
};

type Occurrence = Pick<ExoRunStart, 'workspaceId' | 'sessionId' | 'tokenHash' | 'occurrenceId' | 'runId'>;
type OccurrenceRequest = { readonly transaction: StoreContext; readonly input: Occurrence };
type Admission = {
  readonly scope: ManagedScope;
  readonly grantId: string;
  readonly sealedRevision: string;
  readonly previous: typeof StoredRun.Type | undefined;
};
type LaunchInput = StartInput & Admission & { readonly deploymentId: string };
type StartedRun = Omit<ExoRunReceipt, 'scope' | 'isReplayed'>;
type RecordInput = StartInput & Admission & { readonly run: StartedRun };

async function admit({ transaction, input }: OccurrenceRequest): Promise<Admission> {
  // Start, cancellation and paid dispatch lock the workspace before taking any session locks.
  await lockWorkspace({ client: transaction.client, workspaceId: input.workspaceId });

  const grant = await lockSealedCredential(transaction, input);

  const result = await transaction.client.query(
    `SELECT r.run_id,r.grant_id,r.sealed_revision,r.request_digest,r.deployment_id,r.deployment_run_id,
            r.session_id,r.sealed_digest,coalesce(s.status='running',false) AS is_running
       FROM mechane.exo_runs r
       LEFT JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(r.workspace_id,r.session_id)
      WHERE r.workspace_id=$1 AND r.occurrence_id=$2`,
    [input.workspaceId, input.occurrenceId],
  );

  const [previous] = Schema.decodeUnknownSync(Schema.Array(StoredRun))(result.rows);

  if (previous !== undefined && (previous.run_id !== input.runId || previous.grant_id !== grant.grant_id)) {
    throw new RequestConflict({ reason: 'The exo run occurrence belongs to another assignment' });
  }

  return {
    scope: { workspaceId: input.workspaceId, principalId: grant.issuer_id, isAdmin: true },
    grantId: grant.grant_id,
    sealedRevision: grant.sealed_revision,
    previous,
  };
}

async function cancelRun(request: OccurrenceRequest) {
  const { transaction, input } = request;
  const { grantId, scope, previous } = await admit(request);

  // A cancellation can arrive before the delayed start it must prevent.
  const cancelled = await transaction.client.query(
    `INSERT INTO mechane.exo_run_cancellations(workspace_id,occurrence_id,run_id,grant_id)
     VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING occurrence_id`,
    [input.workspaceId, input.occurrenceId, input.runId, grantId],
  );

  if (cancelled.rows.length === 0 || previous?.is_running !== true) {
    return null;
  }

  return { scope, sessionId: previous.session_id };
}

async function recordRun({ transaction, input, grantId, sealedRevision, run }: RecordInput): Promise<void> {
  const result = await transaction.client.query(
    `WITH bound AS (SELECT statement_timestamp()+interval '10 minutes' AS latest)
     INSERT INTO mechane.exo_runs
       (workspace_id,occurrence_id,run_id,grant_id,tier,deployment_id,deployment_run_id,session_id,sealed_digest,
        deadline,sealed_revision,request_digest)
     SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,coalesce($10::timestamptz,latest),$11,$12 FROM bound
     WHERE $10 IS NULL OR ($10>clock_timestamp() AND $10<=latest) RETURNING occurrence_id`,
    [
      input.workspaceId,
      input.occurrenceId,
      input.runId,
      grantId,
      input.tier,
      run.deploymentId,
      run.deploymentRunId,
      run.sessionId,
      run.sealedDigest,
      input.deadline,
      sealedRevision,
      input.requestDigest,
    ],
  );

  if (result.rows.length === 0) {
    throw new RequestInvalid({ reason: 'The exo run deadline must be within the next ten minutes' });
  }
}

async function launch(request: LaunchInput) {
  const { transaction, keyring, input, scope, deploymentId } = request;
  const deployments = createManagedDeploymentStore(transaction, keyring);
  const specification = await deployments.getExecutionSpecification({ scope, id: deploymentId });

  const started = await deployments.runs.createSessionRun({
    workspaceId: input.workspaceId,
    deploymentId: specification.deploymentId,
    creatorId: specification.creatorId,
    revision: specification.revision,
    ticket: null,
    agentId: specification.agentId,
    agentVersion: specification.agentVersion,
    triggerType: 'manual',
    scheduledAt: null,
    session: { ...specification.sessionInput, ...input.validators, initialEvents: input.initialEvents },
  });

  if (started === null || started.session_id === null) {
    throw new ServiceUnavailable({ reason: 'The exo run deployment did not start a session' });
  }

  // exo verifies the version the session pinned before enabling its bearer.
  const pinned = await loadAgent(transaction, {
    scope,
    id: specification.agentId,
    version: specification.agentVersion,
  });
  const run = {
    sessionId: started.session_id,
    deploymentId,
    deploymentRunId: started.id,
    sealedDigest: exoRunDigest(pinned.definition),
  };

  await recordRun({ ...request, run });

  return { ...run, scope, isReplayed: false };
}

async function startRun(start: StartInput): Promise<ExoRunReceipt> {
  const admission = await admit(start);
  const { input, transaction } = start;
  const { grantId, previous, scope, sealedRevision } = admission;

  const cancelled = await transaction.client.query(
    `SELECT 1 FROM mechane.exo_run_cancellations
      WHERE workspace_id=$1 AND occurrence_id=$2 AND run_id=$3 AND grant_id=$4`,
    [input.workspaceId, input.occurrenceId, input.runId, grantId],
  );

  if (cancelled.rows.length > 0) {
    throw new RequestConflict({ reason: 'The exo run occurrence was cancelled' });
  }

  if (previous !== undefined) {
    if (previous.sealed_revision !== sealedRevision || previous.request_digest !== input.requestDigest) {
      throw new RequestConflict({ reason: 'The exo run request differs from its original assignment' });
    }

    return {
      scope,
      sessionId: previous.session_id,
      deploymentId: previous.deployment_id,
      deploymentRunId: previous.deployment_run_id,
      sealedDigest: previous.sealed_digest,
      isReplayed: true,
    };
  }

  const deploymentId = await prepareTier({ ...start, scope });

  return await launch({ ...start, ...admission, deploymentId });
}

export function createExoRunStore(context: StoreContext, keyring: CredentialKeyring) {
  return {
    start: (input: ExoRunStart) => context.atomic((transaction) => startRun({ transaction, keyring, input })),
    cancel: (input: Occurrence) => context.atomic((transaction) => cancelRun({ transaction, input })),
  };
}
