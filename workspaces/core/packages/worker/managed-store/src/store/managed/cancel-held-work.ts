import {
  lockWorkspaceAuthority,
  ManagedStoreError,
  recordConfigurationAudit,
  StoredText,
} from '@mechane/authority-store';
import type { ManagedDocument, StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { HeldWorkCancellationChanges, WorkspaceNotFound, WorkspaceOwnerRequired } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { readMutationReceipt } from './session-mutation-receipt.ts';
import type { SessionIdentity } from './session-records.ts';
import type { SessionWork } from './work-records.ts';

type CancelHeldWorkInput = SessionIdentity & { readonly context: StoreContext; readonly changes: ManagedDocument };
type HeldWork = SessionWork & Pick<HeldWorkCancellationChanges, 'workId' | 'leaseId' | 'revision'>;
type LockHeldWorkInput = HeldWork & { readonly context: StoreContext; readonly sequence: number | null };
type InspectionTargetInput = HeldWork & WorkspaceActor;
type CancellationTargetInput = SessionWork &
  WorkspaceActor &
  HeldWorkCancellationChanges & { readonly mutationId: string };

const Target = Schema.Struct({ agent_id: StoredText });

function targetAgent({ row }: { readonly row: unknown }): string {
  if (row === undefined) {
    throw new ManagedStoreError(HttpStatusCode.Conflict, 'The work no longer matches the held request');
  }

  return Schema.decodeUnknownSync(Target)(row).agent_id;
}

// The admission view excludes unreleased computers, unresolved losses and allocations requiring recovery.
// The actor checks the exact sequence after inspection. The status projection may lag it, but cannot be newer.
async function lockHeldWork({
  context,
  workspaceId,
  sessionId,
  revision,
  workId,
  leaseId,
  sequence,
}: LockHeldWorkInput): Promise<string> {
  const result = await context.client.query(
    `WITH recovery AS (
       SELECT id,to_timestamp((installed_dispatch_recovery->>'since_ms')::bigint/1000.0) AS cutoff
         FROM mechane.workspaces
        WHERE id=$1 AND installed_dispatch_revision=$3::bigint AND installed_dispatch_hold='{"allowed_session_id":null}'::jsonb
          AND installed_dispatch_recovery->'paused'='false'::jsonb
     )
     SELECT s.agent_id FROM recovery
       JOIN mechane.managed_sessions s ON s.workspace_id=recovery.id
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
       JOIN mechane.managed_work w ON (w.workspace_id,w.environment_id,w.session_id)=(s.workspace_id,s.environment_id,s.id)
       JOIN mechane.installed_dispatch_admission q ON q.work_id=w.id AND q.revision=w.xmin::text
      WHERE s.id=$2 AND w.id=$4 AND w.lease_id IS NOT DISTINCT FROM $5::text
        AND ($6::bigint IS NULL OR s.status_sequence<=$6)
        AND s.status='running' AND s.archived_at IS NULL AND s.initial_events IS NULL
        AND s.installed_recovery_generation IS NULL AND s.child_runtime_mech_ids='{}'::jsonb
        AND s.created_at<recovery.cutoff AND s.updated_at<recovery.cutoff AND s.status_at<recovery.cutoff
        AND e.is_installed AND e.archived_at IS NULL
        AND NOT q.is_allowed AND q.installed_observation='waiting' AND q.eligible_at<=now()
        AND q.demanded_at<recovery.cutoff AND w.created_at<recovery.cutoff AND w.installed_start_attempts=0
        AND w.started_at IS NULL AND w.latest_heartbeat_at IS NULL AND w.stop_requested_at IS NULL
        AND w.stopped_at IS NULL AND NOT w.effects_exposed
        AND ((w.state='queued' AND w.lease_id IS NULL AND w.lease_until IS NULL
              AND w.polled_at IS NULL AND w.acknowledged_at IS NULL)
          OR (w.state='starting' AND w.installation_owned AND w.lease_id IS NOT NULL
              AND w.lease_until<=now() AND w.acknowledged_at<recovery.cutoff))
        AND NOT EXISTS (
          SELECT 1 FROM mechane.managed_work prior
           WHERE (prior.workspace_id,prior.session_id)=(w.workspace_id,w.session_id) AND prior.id<>w.id
             AND (prior.effects_exposed OR prior.stopped_at IS NULL OR prior.state<>'stopped'))
      FOR UPDATE OF s,w FOR SHARE OF e`,
    [workspaceId, sessionId, revision, workId, leaseId, sequence],
  );

  return targetAgent({ row: result.rows[0] });
}

export function createHeldWorkTargets({ context }: { readonly context: StoreContext }) {
  async function inspectionTarget({ principalId, ...target }: InspectionTargetInput): Promise<string> {
    return await context.atomic(async (transaction) => {
      await lockWorkspaceAuthority({
        context: transaction,
        principalId,
        workspaceId: target.workspaceId,
        isOwnerRequired: true,
      });

      return await lockHeldWork({ ...target, context: transaction, sequence: null });
    });
  }

  async function cancellationTarget({
    workspaceId,
    principalId,
    sessionId,
    mutationId,
    ...changes
  }: CancellationTargetInput): Promise<string> {
    return await context.atomic(async (transaction) => {
      await lockWorkspaceAuthority({ context: transaction, workspaceId, principalId, isOwnerRequired: true });

      const receipt = await readMutationReceipt({
        context: transaction,
        workspaceId,
        principalId,
        sessionId,
        mutationId,
        kind: 'cancel-held',
        changes,
      });

      if (receipt.document === null) {
        return await lockHeldWork({ ...changes, workspaceId, sessionId, context: transaction });
      }

      const result = await transaction.client.query(
        "SELECT agent_id FROM mechane.managed_sessions WHERE workspace_id=$1 AND id=$2 AND status='terminated' FOR SHARE",
        [workspaceId, sessionId],
      );

      return targetAgent({ row: result.rows[0] });
    });
  }

  return { inspectionTarget, cancellationTarget };
}

async function authorizeCancellation({
  context,
  scope,
}: Pick<CancelHeldWorkInput, 'context' | 'scope'>): Promise<void> {
  try {
    await lockWorkspaceAuthority({ context, ...scope, isOwnerRequired: true });
  } catch (error) {
    if (error instanceof WorkspaceNotFound) {
      throw new ManagedStoreError(HttpStatusCode.NotFound, 'Workspace not found');
    }

    if (error instanceof WorkspaceOwnerRequired) {
      throw new ManagedStoreError(HttpStatusCode.Forbidden, 'Only a workspace owner can cancel held work');
    }

    throw error;
  }
}

export async function cancelHeldWork({ context, scope, id, changes }: CancelHeldWorkInput): Promise<ManagedDocument> {
  const decoded = Schema.decodeUnknownResult(HeldWorkCancellationChanges, { onExcessProperty: 'error' })(changes);

  if (decoded._tag === 'Failure') {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'Invalid held work cancellation');
  }

  const target = { workspaceId: scope.workspaceId, sessionId: id, ...decoded.success };

  await authorizeCancellation({ context, scope });
  await lockHeldWork({ ...target, context });

  // A prepared cancellation can outlive its key. Check expiry after acquiring the revocation lock.
  const result = await context.client.query(
    `WITH credential AS (
       SELECT expires_at FROM mechane.api_keys
        WHERE id=$4 AND principal_id=$5 AND revoked_at IS NULL FOR SHARE
     ), stopped AS (
       UPDATE mechane.managed_work SET state='stopped',stop_requested_at=now(),stopped_at=now()
         FROM credential WHERE workspace_id=$1 AND session_id=$2 AND id=$3
          AND credential.expires_at>clock_timestamp() RETURNING workspace_id,session_id
     )
     UPDATE mechane.managed_sessions s SET status='terminated',status_at=now(),updated_at=now()
       FROM stopped WHERE (s.workspace_id,s.id)=(stopped.workspace_id,stopped.session_id)`,
    [scope.workspaceId, id, target.workId, target.credentialId, scope.principalId],
  );

  if (result.rowCount !== 1) {
    throw new ManagedStoreError(HttpStatusCode.Forbidden, 'Cancelling held work requires a current owner API key');
  }

  await recordConfigurationAudit({
    context,
    ...scope,
    credentialId: target.credentialId,
    action: 'installed-dispatch.held-work-cancelled',
    targetId: target.workId,
  });

  return { id, status: 'terminated' };
}
