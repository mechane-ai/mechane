import { lockWorkspace, StoredText } from '@mechane/authority-store';
import type { CredentialKeyring, ManagedScope, StoreContext } from '@mechane/authority-store';
import { KeyUnrecognized, RequestConflict, ServiceUnavailable } from '@mechane/protocol';
import { Schema } from 'effect';
import { loadAgent } from './agent-lookup.ts';
import { createManagedDeploymentStore } from './deployments.ts';
import { exoRunDigest } from './exo-run-digest.ts';
import { prepareTier } from './exo-run-tier.ts';
import type { ExoRunStart, ScopedStart, StartInput } from './exo-run-tier.ts';
import { lockWakeCredential } from './exo-wakes.ts';

const StoredRun = Schema.Struct({
  run_id: StoredText,
  tier: StoredText,
  deployment_id: StoredText,
  deployment_run_id: StoredText,
  session_id: StoredText,
  sealed_digest: StoredText,
});

/** The outcome of a start request: the stored or new session and the digest of what that session pinned. */
type ExoRunReceipt = {
  readonly scope: ManagedScope;
  readonly sessionId: string;
  readonly deploymentId: string;
  readonly deploymentRunId: string;
  readonly sealedDigest: string;
  readonly isReplayed: boolean;
};

type Admission = { readonly scope: ManagedScope; readonly grantId: string };
type LaunchInput = StartInput & Admission & { readonly deploymentId: string };
type StartedRun = Omit<ExoRunReceipt, 'scope' | 'isReplayed'>;
type RecordInput = Pick<StartInput, 'transaction' | 'input'> & Admission & { readonly run: StartedRun };

async function admit({ transaction, input }: StartInput): Promise<Admission> {
  // Take the workspace before the grant's shared lock, as every resource write after this does.
  await lockWorkspace({ client: transaction.client, workspaceId: input.workspaceId });

  const { grant, commandDigest } = await lockWakeCredential(transaction, input);

  // A direct command grant authorizes one installed command and never a model session.
  if (commandDigest !== null) {
    throw new KeyUnrecognized({});
  }

  return {
    scope: { workspaceId: input.workspaceId, principalId: grant.issuer_id, isAdmin: true },
    grantId: grant.grant_id,
  };
}

async function replay({ transaction, input, scope }: ScopedStart): Promise<ExoRunReceipt | undefined> {
  const result = await transaction.client.query(
    `SELECT run_id,tier,deployment_id,deployment_run_id,session_id,sealed_digest
       FROM mechane.exo_runs WHERE workspace_id=$1 AND occurrence_id=$2`,
    [input.workspaceId, input.occurrenceId],
  );

  const [previous] = Schema.decodeUnknownSync(Schema.Array(StoredRun))(result.rows);

  if (previous === undefined) {
    return undefined;
  }

  if (previous.run_id !== input.runId || previous.tier !== input.tier) {
    throw new RequestConflict({ reason: 'The exo run occurrence belongs to another run' });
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

async function recordRun({ transaction, input, grantId, run }: RecordInput): Promise<void> {
  await transaction.client.query(
    `INSERT INTO mechane.exo_runs
       (workspace_id,occurrence_id,run_id,grant_id,tier,deployment_id,deployment_run_id,session_id,sealed_digest)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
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
    ],
  );
}

async function launch({ transaction, keyring, input, scope, grantId, deploymentId }: LaunchInput) {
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

  // The digest describes the agent version the session pinned, not the definition that was requested.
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

  await recordRun({ transaction, input, scope, grantId, run });

  return { ...run, scope, isReplayed: false };
}

async function startRun(start: StartInput): Promise<ExoRunReceipt> {
  const admission = await admit(start);
  const replayed = await replay({ ...start, scope: admission.scope });

  if (replayed !== undefined) {
    return replayed;
  }

  const deploymentId = await prepareTier({ ...start, scope: admission.scope });

  return await launch({ ...start, ...admission, deploymentId });
}

export function createExoRunStore(context: StoreContext, keyring: CredentialKeyring) {
  return { start: (input: ExoRunStart) => context.atomic((transaction) => startRun({ transaction, keyring, input })) };
}
