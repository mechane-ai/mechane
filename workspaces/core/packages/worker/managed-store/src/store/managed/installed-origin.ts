import { ManagedStoreError } from '@mechane/authority-store';
import type { ManagedScope, StoreContext } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { findSession } from './session-records.ts';

type OriginInput = { readonly scope: ManagedScope; readonly sessionId: string };
type OriginDecision = { readonly isAllowed: boolean; readonly isTerminated: boolean };

/** Never acknowledge fresh delivery into a held backlog or mix unverified input into an admitted conversation. */
export async function requireOrigin(context: StoreContext, { scope, sessionId }: OriginInput): Promise<void> {
  const { workspaceId, principalId, isAdmin, actorIdentity, origin } = scope;
  const result = await context.client.query<OriginDecision>(
    `SELECT s.status='terminated' AS "isTerminated",CASE
         WHEN NOT e.is_installed OR space.installed_dispatch_recovery IS NULL THEN true
         WHEN s.installed_recovery_generation=(space.installed_dispatch_recovery->>'generation')::integer THEN
           (s.creator_id=$3 AND s.oidc_issuer=$5 AND s.oidc_subject=$6
            AND s.installed_recovery_context_id=$7 AND s.installed_recovery_source_ms=$8) IS TRUE
         ELSE NOT (space.installed_dispatch_recovery->'agent_ids' ? s.agent_id
                   AND mechane.matches_installed_origin(space.installed_dispatch_recovery,$5,$8))
       END AS "isAllowed"
       FROM mechane.managed_sessions s
       JOIN mechane.workspaces space ON space.id=s.workspace_id
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
      WHERE s.workspace_id=$1 AND s.id=$2 AND (s.creator_id=$3 OR $4) FOR SHARE OF space`,
    [
      workspaceId,
      sessionId,
      principalId,
      isAdmin,
      origin?.issuer,
      actorIdentity?.subject,
      origin?.contextId,
      origin?.sourceMs,
    ],
  );
  const decision = result.rows[0];

  if (decision === undefined) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Session not found');
  }

  if (origin !== undefined && decision.isTerminated) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'The session has ended');
  }

  if (!decision.isAllowed) {
    throw new ManagedStoreError(HttpStatusCode.UnprocessableEntity, 'Input does not match the recovery session origin');
  }
}

export async function lockScheduleSession(context: StoreContext, { scope, sessionId }: OriginInput) {
  const session = await findSession(context, { scope, id: sessionId }, true);

  if (session === undefined || session.archived_at !== null || session.status === 'terminated') {
    throw new RequestInvalid({ reason: 'Choose a live managed session' });
  }

  const { workspaceId, principalId, isAdmin } = scope;

  try {
    await requireOrigin(context, { scope: { workspaceId, principalId, isAdmin }, sessionId });
  } catch (error) {
    if (error instanceof ManagedStoreError) {
      throw new RequestConflict({ reason: 'Choose an available session outside dispatch recovery' });
    }

    throw error;
  }

  return session;
}
