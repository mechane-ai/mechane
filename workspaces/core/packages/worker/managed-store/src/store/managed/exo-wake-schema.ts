export const exoWakeMigrationSql = `
CREATE TABLE mechane.exo_wake_grants (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  session_id text NOT NULL,
  issuer_id uuid NOT NULL REFERENCES mechane.principals(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '90 days',
  revoked_at timestamptz,
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX exo_wake_grants_by_target ON mechane.exo_wake_grants(workspace_id,session_id);
CREATE INDEX exo_wake_grants_by_issuer ON mechane.exo_wake_grants(workspace_id,issuer_id);
CREATE TABLE mechane.exo_wake_occurrences (
  id uuid PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES mechane.exo_wake_grants(id) ON DELETE CASCADE,
  work_run_id uuid NOT NULL,
  admitted_at timestamptz
);

CREATE FUNCTION mechane.revoke_exo_wake_authority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.exo_wake_grants SET revoked_at=clock_timestamp()
    WHERE workspace_id=OLD.workspace_id AND issuer_id=OLD.principal_id AND revoked_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_removed_owner_exo_wakes AFTER DELETE ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner') EXECUTE FUNCTION mechane.revoke_exo_wake_authority();
CREATE TRIGGER revoke_demoted_owner_exo_wakes AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.revoke_exo_wake_authority();`;
