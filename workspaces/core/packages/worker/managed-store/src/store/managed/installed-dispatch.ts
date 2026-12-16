import { lockWorkspaceAuthority, recordConfigurationAudit } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { RequestInvalid, WorkspaceDispatch } from '@mechane/protocol';
import { Schema } from 'effect';
import type { SessionWork } from './work-records.ts';

type Change = WorkspaceActor & WorkspaceDispatch;
type Dispatch = typeof WorkspaceDispatch.Encoded;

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
      WHERE s.workspace_id=$1 AND s.id=$2 AND (NOT e.is_installed
        OR space.installed_dispatch_hold IS NULL OR space.installed_dispatch_hold->>'allowed_session_id'=s.id)
      FOR SHARE OF space`,
    [workspaceId, sessionId],
  );

  return allowed.rowCount !== 1;
}

export function createInstalledDispatchStore(context: StoreContext) {
  return {
    isHeld: (input: SessionWork) => isHeld(context, input),
    withAdmission: <T>(input: SessionWork, commit: () => Promise<T>) =>
      context.atomic(async (transaction) => {
        if (await isHeld(transaction, input)) {
          return null;
        }

        return await commit();
      }),
    show: (actor: WorkspaceActor) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ context: transaction, ...actor, isOwnerRequired: true });

        const result = await transaction.client.query<Dispatch>(
          'SELECT installed_dispatch_hold AS hold FROM mechane.workspaces WHERE id=$1',
          [actor.workspaceId],
        );

        return Schema.decodeUnknownSync(WorkspaceDispatch)(result.rows[0]);
      }),
    set: (input: Change) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ context: transaction, ...input, isOwnerRequired: true });

        const { hold } = Schema.encodeSync(WorkspaceDispatch)(input);
        const sessionId = hold?.allowed_session_id;

        if (sessionId !== undefined && sessionId !== null) {
          await requireInstalledSession(transaction, input.workspaceId, sessionId);
        }

        await transaction.client.query('UPDATE mechane.workspaces SET installed_dispatch_hold=$2 WHERE id=$1', [
          input.workspaceId,
          hold,
        ]);
        await recordConfigurationAudit({
          context: transaction,
          ...input,
          action: hold === null ? 'installed-dispatch.resumed' : 'installed-dispatch.held',
          targetId: sessionId ?? input.workspaceId,
        });

        return { hold: input.hold };
      }),
  };
}
