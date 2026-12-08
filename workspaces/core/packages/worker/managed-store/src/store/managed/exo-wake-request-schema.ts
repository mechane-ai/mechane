export const exoWakeRequestMigrationSql = `
CREATE TABLE mechane.exo_wake_requests (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  session_id text NOT NULL,
  issuer_id uuid NOT NULL REFERENCES mechane.principals(id),
  login_key_id uuid NOT NULL REFERENCES mechane.api_keys(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
  approved_at timestamptz,
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX exo_wake_requests_by_pending_issuer
  ON mechane.exo_wake_requests(workspace_id,issuer_id,expires_at) WHERE approved_at IS NULL;
CREATE INDEX exo_wake_requests_by_login ON mechane.exo_wake_requests(login_key_id);
CREATE INDEX exo_wake_requests_by_session ON mechane.exo_wake_requests(workspace_id,session_id);

CREATE FUNCTION mechane.expire_exo_wake_requests() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.exo_wake_requests SET expires_at=clock_timestamp()
    WHERE workspace_id=OLD.workspace_id AND issuer_id=OLD.principal_id
    AND approved_at IS NULL AND expires_at>clock_timestamp();
  RETURN NULL;
END $$;
CREATE TRIGGER expire_removed_owner_exo_wake_requests AFTER DELETE ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner') EXECUTE FUNCTION mechane.expire_exo_wake_requests();
CREATE TRIGGER expire_demoted_owner_exo_wake_requests AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.expire_exo_wake_requests();`;
