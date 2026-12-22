/** One row per started exo run occurrence. The run bearer lives only in the tier's sealed vault credential. */
export const exoRunMigrationSql = `
CREATE TABLE mechane.exo_runs (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id) ON DELETE CASCADE,
  occurrence_id text NOT NULL CHECK (length(occurrence_id) BETWEEN 1 AND 128),
  run_id text NOT NULL,
  grant_id uuid NOT NULL,
  tier text NOT NULL CHECK (tier IN ('fast','deep')),
  deployment_id text NOT NULL,
  deployment_run_id text NOT NULL,
  session_id text NOT NULL,
  sealed_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,occurrence_id)
);
CREATE INDEX exo_runs_by_tier ON mechane.exo_runs(workspace_id,tier,created_at DESC);`;

// Historical receipts remain readable. Only a new start carries evidence of a bounded, approved run.
export const exoRunAuthorityMigrationSql = `
ALTER TABLE mechane.exo_runs
  ADD COLUMN deadline timestamptz,
  ADD COLUMN sealed_revision uuid,
  ADD COLUMN request_digest text;
CREATE INDEX exo_runs_by_session ON mechane.exo_runs(workspace_id,session_id);
CREATE INDEX provider_attempts_pending_session ON mechane.provider_attempts(workspace_id,session_id)
  WHERE state IN ('reserved','dispatched') AND session_id IS NOT NULL;
ALTER TABLE mechane.managed_vault_credentials ADD COLUMN exo_occurrence_id text;
CREATE TABLE mechane.exo_run_cancellations (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id) ON DELETE CASCADE,
  occurrence_id text NOT NULL,
  run_id text NOT NULL,
  grant_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,occurrence_id,run_id,grant_id)
);`;

// Rotation can come from a worker that knows only about wake credentials.
export const exoRunConsentMigrationSql = `
ALTER TABLE mechane.exo_wake_grants ADD COLUMN sealed_revision uuid;

CREATE FUNCTION mechane.clear_sealed_consent() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.sealed_revision := NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER clear_sealed_consent BEFORE UPDATE OF credential_revision,token_hash ON mechane.exo_wake_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.clear_sealed_consent();

CREATE VIEW mechane.exo_personal_message_grants AS
SELECT g.workspace_id,g.session_id,g.issuer_id,g.id AS grant_id,g.sealed_revision,s.agent_id,a.creator_id AS agent_creator_id
FROM mechane.exo_wake_grants g
JOIN mechane.workspaces w ON (w.id,w.personal_owner_id)=(g.workspace_id,g.issuer_id)
JOIN mechane.memberships m ON (m.workspace_id,m.principal_id)=(g.workspace_id,g.issuer_id)
JOIN mechane.managed_sessions s ON (s.workspace_id,s.id,s.creator_id)=(g.workspace_id,g.session_id,g.issuer_id)
JOIN mechane.managed_agents a ON (a.workspace_id,a.id)=(s.workspace_id,s.agent_id)
WHERE m.role='owner' AND NOT coalesce((w.policy->>'isSuspended')::boolean,false)
  AND s.archived_at IS NULL AND s.status<>'terminated' AND a.archived_at IS NULL
  AND g.command_digest IS NULL AND g.revoked_at IS NULL AND g.expires_at>clock_timestamp()
  AND NOT EXISTS (SELECT 1 FROM mechane.exo_import_sessions i WHERE i.session_id=s.id);

CREATE VIEW mechane.exo_run_authority AS
SELECT r.workspace_id,r.session_id,r.occurrence_id,r.deadline,
  (r.deadline>clock_timestamp() AND c.occurrence_id IS NULL AND g.sealed_revision IS NOT NULL
    AND s.archived_at IS NULL AND s.status<>'terminated') IS TRUE AS is_active
FROM mechane.exo_runs r
LEFT JOIN mechane.exo_run_cancellations c USING (workspace_id,occurrence_id,run_id,grant_id)
LEFT JOIN mechane.exo_personal_message_grants g ON (g.workspace_id,g.grant_id,g.sealed_revision)=(r.workspace_id,r.grant_id,r.sealed_revision)
LEFT JOIN mechane.managed_sessions s ON (s.workspace_id,s.id,s.creator_id)=(r.workspace_id,r.session_id,g.issuer_id);`;
