import type { StoreContext } from '@mechane/authority-store';
import type { PluggableSandboxProvider } from '@mechane/sandbox-provider';
import { ManagedReleaseOutcome } from '@mechane/sandbox-wire';
import type { InstalledAllocation } from './installed-session.ts';

type ProviderBinding = InstalledAllocation & {
  readonly provider: PluggableSandboxProvider;
  readonly providerScope: string;
};
type ReleaseResult = InstalledAllocation & {
  readonly releaseRetries: number;
  readonly releaseAttempts: number;
  readonly outcome: ManagedReleaseOutcome;
  readonly providerScope: string | null;
};
type Decision = { readonly released: boolean };
const INITIAL_RETRY_SECONDS = 5;
const RETRY_MAX_SECONDS = 300;
const RETRY_MAX_EXPONENT = 6;
const BLOCKED_RECHECK_SECONDS = 900;
const RETRY_FACTOR = 2;

function recheckSeconds({ outcome, releaseRetries }: ReleaseResult): number {
  switch (outcome) {
    case ManagedReleaseOutcome.Pending:
      return 1;
    case ManagedReleaseOutcome.Retryable: {
      const exponent = Math.min(RETRY_MAX_EXPONENT, releaseRetries);

      return Math.min(RETRY_MAX_SECONDS, INITIAL_RETRY_SECONDS * RETRY_FACTOR ** exponent);
    }
    case ManagedReleaseOutcome.RepairRequired:
    case ManagedReleaseOutcome.Conflict:
      return BLOCKED_RECHECK_SECONDS;
    case ManagedReleaseOutcome.Completed:
    case ManagedReleaseOutcome.RecoveryRequired:
      return 0;
  }
}

export function installedReleaseStore(context: StoreContext) {
  return {
    async bindLaunch(input: ProviderBinding): Promise<boolean> {
      // Null launch intent predates dispatch fencing. Only a new reservation can prove a launch never happened.
      const result = await context.client.query(
        `UPDATE mechane.managed_installed_allocations
            SET provider_scope=$6,launch_requested=true
          WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3 AND generation=$4
            AND provider=$5 AND launch_generation=generation AND release_started_at IS NULL AND released_at IS NULL
            AND mechane.workspace_allows_session_effect(workspace_id,true,session_id)
            AND EXISTS (SELECT 1 FROM mechane.managed_work w
                         WHERE (w.id,w.lease_id)=(managed_installed_allocations.work_id,managed_installed_allocations.lease_id)
                           AND w.state='starting' AND w.lease_until>clock_timestamp() AND NOT w.effects_exposed)
            AND (provider_scope IS NULL OR provider_scope=$6)
            AND (launch_requested=false OR (provider='cloudflare' AND provider_scope=$6))`,
        [
          input.workspaceId,
          input.environmentId,
          input.sessionId,
          input.generation,
          input.provider,
          input.providerScope,
        ],
      );

      return result.rowCount === 1;
    },
    async recheckAfterRepair(input: InstalledAllocation): Promise<void> {
      await context.client.query(
        `UPDATE mechane.managed_installed_allocations
            SET next_check_at=now(),release_retries=0,release_outcome='pending'
          WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3 AND generation=$4
            AND release_started_at IS NOT NULL AND released_at IS NULL`,
        [input.workspaceId, input.environmentId, input.sessionId, input.generation],
      );
    },
    recordRelease: (input: ReleaseResult) => recordRelease(context, input),
  };
}

/** File recovery and physical accounting change together. A late response cannot overwrite a later attempt. */
async function recordRelease(context: StoreContext, input: ReleaseResult): Promise<boolean> {
  const seconds = recheckSeconds(input);
  const result = await context.client.query<Decision>(
    `WITH attempt AS (
       UPDATE mechane.managed_installed_allocations
          SET release_outcome=$6,
              release_retries=CASE WHEN $6='retryable' THEN release_retries+1 ELSE 0 END,
              release_blocked_at=CASE WHEN $6 IN ('repair_required','conflict') THEN coalesce(release_blocked_at,now())
                                      ELSE release_blocked_at END,
              provider_scope=coalesce(provider_scope,$7),
              next_check_at=now()+$8*interval '1 second',
              released_at=CASE WHEN $6 IN ('completed','recovery_required') THEN now() END
        WHERE workspace_id=$1 AND environment_id=$2 AND session_id=$3 AND generation=$4
          AND release_attempts=$5 AND next_check_at>clock_timestamp() AND release_started_at IS NOT NULL AND released_at IS NULL
          AND (provider_scope IS NULL OR provider_scope=$7)
        RETURNING work_id,lease_id,released_at),
     completed AS (
       UPDATE mechane.installed_progress SET
         last_released_at_ms=greatest(last_released_at_ms,floor(extract(epoch FROM attempt.released_at)*1000)::bigint)
       FROM attempt WHERE singleton AND $6='completed' AND attempt.released_at IS NOT NULL),
     stopped AS (
       UPDATE mechane.managed_work w SET state='stopped',stopped_at=coalesce(w.stopped_at,now())
         FROM attempt WHERE (w.id,w.lease_id)=(attempt.work_id,attempt.lease_id)
           AND attempt.released_at IS NOT NULL AND w.state='active'
           AND NOT w.effects_exposed AND w.lease_until<=clock_timestamp())
     SELECT released_at IS NOT NULL AS released FROM attempt`,
    [
      input.workspaceId,
      input.environmentId,
      input.sessionId,
      input.generation,
      input.releaseAttempts,
      input.outcome,
      input.providerScope,
      seconds,
    ],
  );

  return result.rows[0]?.released === true;
}
