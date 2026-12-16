/** Each organization starts with its installation's sandbox alongside any external worker environments. */
export const installedEnvironmentMigrationSql = `
CREATE FUNCTION mechane.install_sandbox_environment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO mechane.managed_environments(id, workspace_id, creator_id, name)
    VALUES ('env_' || replace(NEW.id::text, '-', ''), NEW.id, NEW.creator_id, 'Mechane sandbox');
  RETURN NEW;
END;
$$;
CREATE TRIGGER install_sandbox_environment AFTER INSERT ON mechane.workspaces
  FOR EACH ROW WHEN (NEW.personal_owner_id IS NULL) EXECUTE FUNCTION mechane.install_sandbox_environment();
INSERT INTO mechane.managed_environments(id, workspace_id, creator_id, name)
  SELECT 'env_' || replace(id::text, '-', ''), id, creator_id, 'Mechane sandbox'
  FROM mechane.workspaces WHERE personal_owner_id IS NULL;
`;

/** Publish the installed environment for personal workspaces, including accounts created before this release. */
export const personalEnvironmentMigrationSql = `
DROP TRIGGER install_sandbox_environment ON mechane.workspaces;
CREATE TRIGGER install_sandbox_environment AFTER INSERT ON mechane.workspaces
  FOR EACH ROW EXECUTE FUNCTION mechane.install_sandbox_environment();
INSERT INTO mechane.managed_environments(id, workspace_id, creator_id, name)
  SELECT 'env_' || replace(id::text, '-', ''), id, creator_id, 'Mechane sandbox'
  FROM mechane.workspaces WHERE personal_owner_id IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
`;

/** Apply the current default name to new installed environments and preserve existing names. */
export const sandboxNameMigrationSql = `
CREATE OR REPLACE FUNCTION mechane.install_sandbox_environment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO mechane.managed_environments(id, workspace_id, creator_id, name)
    VALUES ('env_' || replace(NEW.id::text, '-', ''), NEW.id, NEW.creator_id, 'mechane sandbox');
  RETURN NEW;
END;
$$;
`;

/** Policy replacements leave the owner's hold intact. Dispatch takes a shared lock against a concurrent change. */
export const installedDispatchMigrationSql = `
ALTER TABLE mechane.workspaces ADD COLUMN installed_dispatch_hold jsonb;
CREATE FUNCTION mechane.workspace_allows_worker_effect(workspace uuid, installed boolean, worker_session text)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER AS $dispatch$
  SELECT mechane.workspace_allows_worker_effect(workspace, installed) AND (NOT installed OR EXISTS (
    SELECT 1 FROM mechane.workspaces space WHERE space.id=workspace
      AND (space.installed_dispatch_hold IS NULL OR space.installed_dispatch_hold->>'allowed_session_id'=worker_session)
    FOR SHARE OF space
  ));
$dispatch$;
`;
