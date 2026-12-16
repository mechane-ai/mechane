/** The original hold, view and grant function stay closed to workers that cannot verify recovery inputs. */
export const installedRecoveryMigrationSql = `
ALTER TABLE mechane.workspaces
  ADD COLUMN installed_dispatch_revision integer NOT NULL DEFAULT 0,
  ADD COLUMN installed_dispatch_recovery jsonb;

ALTER TABLE mechane.managed_sessions
  ADD COLUMN installed_recovery_generation integer,
  ADD COLUMN installed_recovery_context_id uuid,
  ADD COLUMN installed_recovery_source_ms bigint;

ALTER TABLE mechane.installed_progress
  ADD COLUMN oldest_runnable_work_id text,
  ADD COLUMN complete_sweep_at_ms bigint,
  ADD COLUMN last_released_at_ms bigint NOT NULL DEFAULT 0;

-- A previous writer can still issue an emergency hold. It cannot remove a recovery boundary.
CREATE FUNCTION mechane.hold_installed_dispatch() RETURNS trigger LANGUAGE plpgsql AS $hold$
BEGIN
  IF OLD.installed_dispatch_recovery IS NOT NULL THEN
    IF NEW.installed_dispatch_hold IS DISTINCT FROM '{"allowed_session_id":null}'::jsonb THEN
      RAISE EXCEPTION 'Finish installed dispatch recovery before changing the hold';
    END IF;
    NEW.installed_dispatch_recovery := jsonb_set(OLD.installed_dispatch_recovery,'{paused}','true'::jsonb);
  END IF;
  NEW.installed_dispatch_revision := OLD.installed_dispatch_revision+1;
  RETURN NEW;
END;
$hold$;
CREATE TRIGGER hold_installed_dispatch BEFORE UPDATE OF installed_dispatch_hold ON mechane.workspaces
  FOR EACH ROW EXECUTE FUNCTION mechane.hold_installed_dispatch();

CREATE FUNCTION mechane.matches_installed_origin(recovery jsonb,issuer text,source_ms bigint)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER AS $origin$
  SELECT (recovery->>'trusted_issuer'=issuer AND source_ms>(recovery->>'since_ms')::bigint
          AND source_ms<=extract(epoch FROM clock_timestamp())*1000) IS TRUE;
$origin$;

CREATE FUNCTION mechane.installed_dispatch_allowed(hold jsonb,recovery jsonb,worker_session text,generation integer)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER AS $dispatch$
  SELECT (CASE WHEN recovery IS NULL THEN hold IS NULL OR hold->>'allowed_session_id'=worker_session
               ELSE hold='{"allowed_session_id":null}'::jsonb AND recovery->'paused'='false'::jsonb
                 AND generation=(recovery->>'generation')::integer END) IS TRUE;
$dispatch$;

CREATE FUNCTION mechane.workspace_allows_session_effect(workspace uuid,installed boolean,worker_session text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER AS $effect$
  SELECT mechane.workspace_allows_worker_effect(workspace,installed) AND (NOT installed OR EXISTS (
    SELECT 1 FROM mechane.workspaces space
      JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(space.id,worker_session)
      WHERE space.id=workspace AND mechane.installed_dispatch_allowed(
        space.installed_dispatch_hold,space.installed_dispatch_recovery,s.id,s.installed_recovery_generation)
      FOR SHARE OF space
  ));
$effect$;

CREATE VIEW mechane.installed_dispatch_admission AS
SELECT q.workspace_id,q.environment_id,q.session_id,q.agent_id,q.work_id,q.revision,
       q.installed_observation,q.installed_observed_at,q.installed_start_attempts,
       q.demanded_at,q.eligible_at,q.is_repeat,q.machine_limit,
       (NOT coalesce((space.policy->>'isSuspended')::boolean,false)
        AND coalesce((space.policy->>'hasSandboxes')::boolean,true) AND q.machine_limit>0
        AND mechane.installed_dispatch_allowed(
          space.installed_dispatch_hold,space.installed_dispatch_recovery,s.id,s.installed_recovery_generation)
       ) AS is_allowed
  FROM mechane.installed_admission q
  JOIN mechane.workspaces space ON space.id=q.workspace_id
  JOIN mechane.managed_sessions s ON (s.workspace_id,s.id)=(q.workspace_id,q.session_id);
`;
