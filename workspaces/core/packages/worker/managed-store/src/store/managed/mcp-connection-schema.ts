export const mcpConnectionMigrationSql = `
CREATE TABLE mechane.mcp_connections (
  workspace_id uuid NOT NULL,
  principal_id uuid NOT NULL,
  server_id text NOT NULL,
  binding text NOT NULL,
  revision uuid NOT NULL UNIQUE,
  envelope jsonb,
  state_hash text UNIQUE,
  session_hash text,
  expires_at timestamptz,
  PRIMARY KEY (workspace_id,principal_id,server_id),
  FOREIGN KEY (workspace_id,principal_id) REFERENCES mechane.memberships ON DELETE CASCADE,
  CHECK ((state_hash IS NULL) = (session_hash IS NULL)),
  CHECK ((expires_at IS NULL) = (state_hash IS NULL AND envelope IS NOT NULL))
);
CREATE INDEX mcp_connections_expiry ON mechane.mcp_connections(expires_at) WHERE expires_at IS NOT NULL;
CREATE FUNCTION mechane.disconnect_demoted_mcp_owner() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM mechane.mcp_connections WHERE workspace_id=OLD.workspace_id AND principal_id=OLD.principal_id;
  RETURN NULL;
END $$;
CREATE TRIGGER disconnect_demoted_mcp_owner AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.disconnect_demoted_mcp_owner();`;
