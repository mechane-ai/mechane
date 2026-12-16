export const installedAdmissionMigrationSql = `
ALTER TABLE mechane.managed_installed_allocations
  ADD COLUMN allocated_at timestamptz,
  ADD COLUMN provider_scope text,
  ADD COLUMN launch_generation bigint,
  ADD COLUMN launch_requested boolean,
  ADD COLUMN release_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN release_retries integer NOT NULL DEFAULT 0,
  ADD COLUMN release_outcome text,
  ADD COLUMN release_blocked_at timestamptz;

ALTER TABLE mechane.managed_work
  ADD COLUMN installed_start_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN installed_demand_at timestamptz,
  ADD COLUMN installed_observation text,
  ADD COLUMN installed_observed_at timestamptz,
  ADD COLUMN loss_checked_at timestamptz;

CREATE VIEW mechane.installed_admission AS
SELECT w.workspace_id,w.environment_id,w.session_id,s.agent_id,w.id AS work_id,w.xmin::text AS revision,
       w.installed_observation,w.installed_observed_at,w.installed_start_attempts,
       coalesce(w.installed_demand_at,w.created_at) AS demanded_at,
       greatest(coalesce(w.installed_demand_at,w.created_at),
         CASE WHEN w.state='starting' AND w.latest_heartbeat_at IS NULL
           THEN w.lease_until + interval '1 minute' * power(2,least(6,greatest(0,w.installed_start_attempts-1)))
         END) AS eligible_at,
       (w.state='starting' AND w.latest_heartbeat_at IS NULL AND w.installed_start_attempts>=2) AS is_repeat,
       coalesce((space.policy->>'machines')::int,1) AS machine_limit,
       (NOT coalesce((space.policy->>'isSuspended')::boolean,false)
        AND coalesce((space.policy->>'hasSandboxes')::boolean,true)
        AND coalesce((space.policy->>'machines')::int,1)>0
        AND (space.installed_dispatch_hold IS NULL OR space.installed_dispatch_hold->>'allowed_session_id'=w.session_id))
        IS TRUE AS is_allowed
  FROM mechane.managed_work w
  JOIN mechane.workspaces space ON space.id=w.workspace_id
  JOIN mechane.managed_environments e ON (e.workspace_id,e.id)=(w.workspace_id,w.environment_id)
  JOIN mechane.managed_sessions s ON (s.workspace_id,s.environment_id,s.id)=(w.workspace_id,w.environment_id,w.session_id)
 WHERE e.is_installed AND e.archived_at IS NULL AND s.archived_at IS NULL AND s.status<>'terminated'
   AND w.stopped_at IS NULL AND NOT w.effects_exposed
   AND (w.state='queued' OR (w.state='starting' AND w.installation_owned AND w.lease_until IS NOT NULL))
   AND (w.lease_until IS NULL OR w.lease_until<=now())
   AND NOT EXISTS (
     SELECT 1 FROM mechane.managed_work dirty
      WHERE (dirty.workspace_id,dirty.session_id)=(w.workspace_id,w.session_id)
        AND dirty.effects_exposed AND (dirty.stopped_at IS NOT NULL OR dirty.lease_until<=now()))
   AND NOT EXISTS (
     SELECT 1 FROM mechane.managed_installed_allocations a
      WHERE (a.workspace_id,a.session_id)=(w.workspace_id,w.session_id)
        AND (a.released_at IS NULL OR a.release_outcome='recovery_required'));

CREATE TABLE mechane.installed_progress (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  sweep_at_ms bigint NOT NULL DEFAULT 0,
  last_allocated_at_ms bigint NOT NULL DEFAULT 0,
  was_waiting boolean NOT NULL DEFAULT false,
  repair_since_ms bigint,
  stalled_since_ms bigint
);
INSERT INTO mechane.installed_progress DEFAULT VALUES;
`;
