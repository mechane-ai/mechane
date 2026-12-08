export const reviewClientMigrationSql = `
ALTER TABLE mechane.exo_wake_requests ADD COLUMN denied_expires_at timestamptz;

CREATE TABLE mechane.review_client_pairs (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  session_id text NOT NULL,
  principal_id uuid NOT NULL REFERENCES mechane.principals(id),
  login_key_id uuid REFERENCES mechane.api_keys(id) ON DELETE SET NULL,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  user_code text NOT NULL,
  handle_nonce uuid NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
  approved_at timestamptz,
  revoked_at timestamptz,
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX review_client_pairs_by_owner
  ON mechane.review_client_pairs(workspace_id,principal_id,expires_at);
CREATE INDEX review_client_pairs_by_login ON mechane.review_client_pairs(login_key_id) WHERE login_key_id IS NOT NULL;

CREATE FUNCTION mechane.revoke_removed_owner_review_clients() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.review_client_pairs SET revoked_at=clock_timestamp()
    WHERE workspace_id=OLD.workspace_id AND principal_id=OLD.principal_id
    AND revoked_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_removed_owner_review_clients AFTER DELETE ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner') EXECUTE FUNCTION mechane.revoke_removed_owner_review_clients();
CREATE TRIGGER revoke_demoted_owner_review_clients AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.revoke_removed_owner_review_clients();`;
