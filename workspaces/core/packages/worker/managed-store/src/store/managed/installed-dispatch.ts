import { lockWorkspaceAuthority, recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid, WorkspaceDispatch, WorkspaceDispatchChange } from '@mechane/protocol';
import type { DispatchRecoveryRequest } from '@mechane/protocol';
import { Option, Schema } from 'effect';
import { createHeldWorkTargets } from './cancel-held-work.ts';
import { requireOrigin } from './installed-origin.ts';
import type { SessionWork } from './work-records.ts';

type Change = WorkspaceActor & WorkspaceDispatchChange;
type Recover = WorkspaceActor & DispatchRecoveryRequest;
type Finish = WorkspaceActor & { readonly revision: number };

async function requireInstalledSession(context: StoreContext, workspaceId: string, sessionId: string): Promise<void> {
  const result = await context.client.query(
    `SELECT s.id FROM mechane.managed_sessions s
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
      WHERE s.workspace_id=$1 AND s.id=$2 AND e.is_installed AND s.archived_at IS NULL AND s.status<>'terminated'
      FOR SHARE OF s,e`,
    [workspaceId, sessionId],
  );

  if (result.rowCount !== 1) {
    throw new RequestInvalid({ reason: 'Choose an active installed session in this workspace' });
  }
}

async function isHeld(context: StoreContext, { workspaceId, sessionId }: SessionWork) {
  const allowed = await context.client.query(
    `SELECT s.id FROM mechane.managed_sessions s
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
       JOIN mechane.workspaces space ON space.id=s.workspace_id
      WHERE s.workspace_id=$1 AND s.id=$2 AND (NOT e.is_installed OR mechane.installed_dispatch_allowed(
        space.installed_dispatch_hold,space.installed_dispatch_recovery,s.id,s.installed_recovery_generation))
      FOR SHARE OF space`,
    [workspaceId, sessionId],
  );

  return allowed.rowCount !== 1;
}

async function readDispatch(context: StoreContext, workspaceId: string) {
  const result = await context.client.query(
    `SELECT installed_dispatch_hold AS hold,installed_dispatch_revision AS revision,
       installed_dispatch_recovery || jsonb_build_object('since',
         to_char(to_timestamp((installed_dispatch_recovery->>'since_ms')::bigint/1000.0) AT TIME ZONE 'UTC',
                 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) AS recovery
     FROM mechane.workspaces WHERE id=$1`,
    [workspaceId],
  );

  return Schema.decodeUnknownSync(WorkspaceDispatch)(result.rows[0]);
}

function requireRevision(current: WorkspaceDispatch, input: Change | Finish): void {
  if (current.revision !== input.revision) {
    throw new RequestConflict({ reason: 'Read the current dispatch revision before admitting work' });
  }
}

async function changeHold(context: StoreContext, input: Change) {
  const { hold } = Schema.encodeSync(WorkspaceDispatchChange)(input);
  const sessionId = hold?.allowed_session_id;

  if (hold === null || hold.allowed_session_id !== null) {
    const current = await readDispatch(context, input.workspaceId);

    requireRevision(current, input);

    if (Option.isSome(current.recovery)) {
      throw new RequestConflict({ reason: 'Finish recovery before resuming dispatch or admitting a single session' });
    }

    if (sessionId !== undefined && sessionId !== null) {
      await requireInstalledSession(context, input.workspaceId, sessionId);
    }
  }

  await context.client.query('UPDATE mechane.workspaces SET installed_dispatch_hold=$2 WHERE id=$1', [
    input.workspaceId,
    hold,
  ]);

  await recordConfigurationAudit({
    context,
    ...input,
    action: hold === null ? 'installed-dispatch.resumed' : 'installed-dispatch.held',
    targetId: sessionId ?? input.workspaceId,
  });
}

function requireRecoveryScope({ hold, recovery }: WorkspaceDispatch, input: Recover) {
  if (Option.isNone(hold) || Option.isSome(hold.value.allowedSessionId)) {
    throw new RequestConflict({ reason: 'Hold every installed session before starting recovery' });
  }

  if (Option.isNone(recovery)) {
    return;
  }

  const { isPaused, trustedIssuer, agentIds } = recovery.value;

  if (!isPaused) {
    throw new RequestConflict({ reason: 'Dispatch recovery is already active' });
  }

  const requested = new Set(input.agentIds);
  const sameAgents = agentIds.length === requested.size && agentIds.every((agentId) => requested.has(agentId));

  if (trustedIssuer !== input.trustedIssuer || !sameAgents) {
    throw new RequestConflict({ reason: 'Keep the same issuer and agents when continuing recovery' });
  }
}

async function recoverDispatch(context: StoreContext, input: Recover) {
  const current = await readDispatch(context, input.workspaceId);

  requireRevision(current, input);
  requireRecoveryScope(current, input);

  const agents = await context.client.query(
    'SELECT id FROM mechane.managed_agents WHERE workspace_id=$1 AND id=ANY($2::text[]) AND archived_at IS NULL FOR SHARE',
    [input.workspaceId, input.agentIds],
  );

  if (agents.rowCount !== input.agentIds.length) {
    throw new RequestInvalid({ reason: 'Choose active agents in this workspace' });
  }

  await context.client.query(
    `UPDATE mechane.workspaces SET installed_dispatch_revision=installed_dispatch_revision+1,
       installed_dispatch_recovery=coalesce(installed_dispatch_recovery,jsonb_build_object(
         'generation',installed_dispatch_revision+1,'since_ms',floor(extract(epoch FROM clock_timestamp())*1000)::bigint,
         'trusted_issuer',$2::text,'agent_ids',$3::text[])) || '{"paused":false}'::jsonb
      WHERE id=$1`,
    [input.workspaceId, input.trustedIssuer, input.agentIds],
  );

  await recordConfigurationAudit({
    context,
    ...input,
    action: 'installed-dispatch.recovery-started',
    targetId: input.workspaceId,
  });
}

async function finishRecovery(context: StoreContext, input: Finish) {
  const current = await readDispatch(context, input.workspaceId);

  requireRevision(current, input);

  if (Option.isNone(current.recovery) || !current.recovery.value.isPaused) {
    throw new RequestConflict({ reason: 'Pause dispatch recovery before finishing it' });
  }

  await context.client.query(
    `UPDATE mechane.workspaces SET installed_dispatch_revision=installed_dispatch_revision+1,
       installed_dispatch_recovery=NULL WHERE id=$1`,
    [input.workspaceId],
  );

  await recordConfigurationAudit({
    context,
    ...input,
    action: 'installed-dispatch.recovery-finished',
    targetId: input.workspaceId,
  });
}

export function createInstalledDispatchStore(context: StoreContext) {
  async function ownerDispatch<Input extends WorkspaceActor>(
    input: Input,
    change?: (transaction: StoreContext, input: Input) => Promise<void>,
  ) {
    return await context.atomic(async (transaction) => {
      await lockWorkspaceAuthority({ context: transaction, ...input, isOwnerRequired: true });
      await change?.(transaction, input);

      return await readDispatch(transaction, input.workspaceId);
    });
  }

  return {
    ...createHeldWorkTargets({ context }),
    isHeld: (input: SessionWork) => isHeld(context, input),
    requireOrigin: (input: Parameters<typeof requireOrigin>[1]) => requireOrigin(context, input),
    withAdmission: <T>(input: SessionWork, commit: () => Promise<T>) =>
      context.atomic(async (transaction) => {
        if (await isHeld(transaction, input)) {
          return null;
        }

        return await commit();
      }),
    show: (actor: WorkspaceActor) => ownerDispatch(actor),
    set: (input: Change) => ownerDispatch(input, changeHold),
    recover: (input: Recover) => ownerDispatch(input, recoverDispatch),
    finishRecovery: (input: Finish) => ownerDispatch(input, finishRecovery),
  };
}
