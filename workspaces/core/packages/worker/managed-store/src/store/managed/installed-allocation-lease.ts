import { StoredText, StoredTimestamp } from '@mechane/authority-store';
import type { StoreContext } from '@mechane/authority-store';
import { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import { Schema } from 'effect';
import type { InstalledSession } from './installed-session.ts';

const AllocationLease = Schema.Struct({
  generation: Schema.Int,
  provider: PluggableSandboxProvider,
  providerScope: Schema.NullOr(StoredText),
  state: Schema.Literals(['active', 'releasing', 'released']),
  workId: StoredText,
  leaseId: StoredText,
  hasExposedEffects: Schema.NullOr(Schema.Boolean),
  nextCheckAt: StoredTimestamp,
  releaseStartedAt: Schema.NullOr(StoredTimestamp),
  releasedAt: Schema.NullOr(StoredTimestamp),
});

type AllocationLease = typeof AllocationLease.Type;

type Lookup = { readonly context: StoreContext; readonly session: InstalledSession };

export async function readInstalledAllocationLease({ context, session }: Lookup): Promise<AllocationLease | null> {
  const result = await context.client.query(
    `SELECT a.generation::float8 AS generation, a.provider, a.provider_scope AS "providerScope",
            a.work_id AS "workId", a.lease_id AS "leaseId",
            a.next_check_at AS "nextCheckAt", a.release_started_at AS "releaseStartedAt",
            a.released_at AS "releasedAt", w.effects_exposed AS "hasExposedEffects",
            CASE WHEN a.released_at IS NOT NULL THEN 'released'
                 WHEN a.release_started_at IS NOT NULL THEN 'releasing' ELSE 'active' END AS state
       FROM mechane.managed_installed_allocations a
       LEFT JOIN mechane.managed_work w ON (w.workspace_id,w.environment_id,w.session_id,w.id,w.lease_id)
         =(a.workspace_id,a.environment_id,a.session_id,a.work_id,a.lease_id)
      WHERE a.workspace_id=$1 AND a.environment_id=$2 AND a.session_id=$3`,
    [session.workspaceId, session.environmentId, session.sessionId],
  );

  const row = result.rows[0];

  if (row === undefined) {
    return null;
  }

  return Schema.decodeUnknownSync(AllocationLease, { onExcessProperty: 'error' })(row);
}
