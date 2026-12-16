import { ManagedStoreError } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { digestWorkToken } from './work-records.ts';
import type { SessionWork } from './work-records.ts';

type SessionCredential = SessionWork & { readonly token: string; readonly canPreserve: boolean };
type WorkerLease = SessionWork & { readonly leaseId: string };

export function workerDispatch(context: StoreContext) {
  return (input: WorkerLease, commit: () => Promise<void>) =>
    context.atomic(async (transaction) => {
      const result = await transaction.client.query(
        `SELECT id FROM mechane.managed_work w WHERE workspace_id=$1 AND session_id=$2 AND lease_id=$3
         AND state IN ('starting','active') AND lease_until>clock_timestamp()
         AND mechane.workspace_allows_worker_effect(w.workspace_id,w.installation_owned,w.session_id) FOR SHARE OF w`,
        [input.workspaceId, input.sessionId, input.leaseId],
      );

      if (result.rowCount !== 1) {
        return false;
      }

      // Keep the lease and workspace locked until Pi records the calls this page admits.
      await commit();

      return true;
    });
}

export async function lockManagedResourceWork(context: StoreContext, credential: SessionCredential): Promise<void> {
  const digest = digestWorkToken(credential.token);

  const rows = await context.client.query(
    `SELECT id FROM mechane.managed_work w WHERE workspace_id=$1 AND session_id=$2 AND token_hash=$3
     AND state IN ('starting','active','stopping') AND lease_until>clock_timestamp()
     AND CASE WHEN $4 AND w.effects_exposed THEN mechane.workspace_allows_worker_effect(w.workspace_id,w.installation_owned)
         ELSE mechane.workspace_allows_worker_effect(w.workspace_id,w.installation_owned,w.session_id) END FOR SHARE OF w`,
    [credential.workspaceId, credential.sessionId, digest, credential.canPreserve],
  );

  if (rows.rowCount !== 1) {
    throw new ManagedStoreError(HttpStatusCode.Forbidden, 'Work credential no longer authorizes this session');
  }
}
