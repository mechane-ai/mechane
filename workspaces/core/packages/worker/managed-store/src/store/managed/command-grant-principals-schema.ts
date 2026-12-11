/**
 * Allow workspace OIDC and installation principals to hold managed command grants while preserving member removal
 * revocation.
 */
export const commandGrantPrincipalsMigrationSql = `
ALTER TABLE mechane.managed_command_grants
  DROP CONSTRAINT IF EXISTS managed_command_grants_workspace_id_principal_id_fkey,
  ADD CONSTRAINT managed_command_grants_principal_id_fkey
    FOREIGN KEY (principal_id) REFERENCES mechane.principals(id) ON DELETE CASCADE;

CREATE FUNCTION mechane.revoke_removed_member_command_grants() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM mechane.managed_command_grants
    WHERE workspace_id = OLD.workspace_id AND principal_id = OLD.principal_id;
  RETURN NULL;
END $$;

CREATE TRIGGER revoke_removed_member_command_grants AFTER DELETE ON mechane.memberships
  FOR EACH ROW EXECUTE FUNCTION mechane.revoke_removed_member_command_grants();
`;
