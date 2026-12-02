import { lockWorkspaceAuthority, StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { StoreContext, WorkspaceActor } from '@mechane/authority-store';
import { KeyUnrecognized } from '@mechane/protocol';
import { Schema } from 'effect';
import { createSharingAuthorizations } from './sharing-authorizations.ts';
import { createSharingProjections } from './sharing-projections.ts';
import { sharingNotFound } from './sharing-scope.ts';

const OwnerGrant = Schema.Struct({
  grant_id: StoredText,
  agent_id: StoredText,
  client_id: StoredText,
  exo_workspace_id: StoredText,
  routine_ids: Schema.Array(StoredText),
  deployment_ids: Schema.Array(StoredText),
  created_at: StoredTimestamp,
  expires_at: StoredTimestamp,
});

export function createSharingStore(context: StoreContext) {
  return {
    ...createSharingAuthorizations(context),
    ...createSharingProjections(context),
    listGrants: (actor: WorkspaceActor) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...actor, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query(
          `SELECT g.grant_id,g.agent_id,g.client_id,g.exo_workspace_id,g.routine_ids,g.deployment_ids,g.created_at,g.expires_at
         FROM mechane.sharing_grants g JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(g.workspace_id,g.agent_id)
         JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.principal_id)
         WHERE g.workspace_id=$1 AND g.token_hash IS NOT NULL AND g.expires_at>clock_timestamp()
           AND a.archived_at IS NULL AND m.role='owner' ORDER BY g.created_at DESC,g.grant_id DESC`,
          [actor.workspaceId],
        );

        return { items: Schema.decodeUnknownSync(Schema.Array(OwnerGrant))(result.rows) };
      }),
    revokeGrant: (input: WorkspaceActor & { readonly grantId: string }) =>
      context.atomic(async (transaction) => {
        await lockWorkspaceAuthority({ ...input, context: transaction, isOwnerRequired: true });

        const result = await transaction.client.query(
          'DELETE FROM mechane.sharing_grants WHERE workspace_id=$1 AND grant_id::text=$2 RETURNING grant_id',
          [input.workspaceId, input.grantId],
        );

        if (result.rows.length === 0) {
          throw sharingNotFound();
        }

        return { revoked: true as const };
      }),
    async disconnect({ tokenHash }: { readonly tokenHash: string }) {
      const result = await context.client.query(
        'DELETE FROM mechane.sharing_grants WHERE token_hash=$1 AND expires_at>clock_timestamp() RETURNING grant_id',
        [tokenHash],
      );

      if (result.rows.length === 0) {
        throw new KeyUnrecognized();
      }

      return { revoked: true as const };
    },
  };
}
