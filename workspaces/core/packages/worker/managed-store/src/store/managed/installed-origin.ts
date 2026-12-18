import { ManagedStoreError } from '@mechane/authority-store';
import type { ManagedScope, StoreContext } from '@mechane/authority-store';
import { RequestConflict, RequestInvalid } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { findSession } from './session-records.ts';

type OriginInput = { readonly scope: ManagedScope; readonly sessionId: string };
type DeliveryInput = OriginInput & { readonly isResumingFailedInput?: boolean };
type OriginDecision = { readonly isAllowed: boolean; readonly isTerminated: boolean };

async function deliveryOrigin(
  context: StoreContext,
  { scope, sessionId, isResumingFailedInput = false }: DeliveryInput,
) {
  const { workspaceId, principalId, isAdmin, actorIdentity, origin } = scope;

  if (isResumingFailedInput && (origin === undefined || origin.issuer !== actorIdentity?.issuer)) {
    throw new ManagedStoreError(HttpStatusCode.Forbidden, 'A continuation requires the original signed source');
  }

  const result = await context.client.query<OriginDecision>(
    `SELECT s.status='terminated' AS "isTerminated",CASE
         WHEN $9 THEN e.is_installed AND e.archived_at IS NULL AND s.archived_at IS NULL
           AND s.initial_events IS NULL AND source.matches
           AND mechane.installed_dispatch_allowed(space.installed_dispatch_hold,space.installed_dispatch_recovery,
             s.id,s.installed_recovery_generation)
         WHEN NOT e.is_installed OR space.installed_dispatch_recovery IS NULL THEN true
         WHEN s.installed_recovery_generation=(space.installed_dispatch_recovery->>'generation')::integer THEN source.matches
         ELSE NOT (space.installed_dispatch_recovery->'agent_ids' ? s.agent_id
                   AND mechane.matches_installed_origin(space.installed_dispatch_recovery,$5,$8))
       END AS "isAllowed"
       FROM mechane.managed_sessions s
       JOIN mechane.workspaces space ON space.id=s.workspace_id
       JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(s.workspace_id,s.environment_id)
       CROSS JOIN LATERAL (SELECT (s.creator_id=$3 AND s.oidc_issuer=$5 AND s.oidc_subject=$6
         AND s.installed_recovery_context_id=$7 AND s.installed_recovery_source_ms=$8) IS TRUE AS matches) source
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
      isResumingFailedInput,
    ],
  );

  return result.rows[0];
}

/** Never acknowledge fresh delivery into a held backlog or mix unverified input into an admitted conversation. */
export async function requireOrigin(context: StoreContext, input: DeliveryInput): Promise<void> {
  const decision = await deliveryOrigin(context, input);

  if (decision === undefined) {
    throw new ManagedStoreError(HttpStatusCode.NotFound, 'Session not found');
  }

  if (input.scope.origin !== undefined && decision.isTerminated) {
    throw new ManagedStoreError(HttpStatusCode.BadRequest, 'The session has ended');
  }

  if (!decision.isAllowed) {
    throw new ManagedStoreError(
      HttpStatusCode.UnprocessableEntity,
      'Input does not match the installed session origin',
    );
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
