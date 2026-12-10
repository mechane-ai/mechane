/** Support installed environments with frozen runtime specifications and canonical digests. */
export const immutableEnvironmentMigrationSql = `
ALTER TABLE mechane.managed_environments
  ADD COLUMN is_installed boolean NOT NULL DEFAULT false,
  ADD COLUMN runtime_spec jsonb CHECK (runtime_spec IS NULL OR jsonb_typeof(runtime_spec) = 'object'),
  ADD COLUMN runtime_digest text CHECK (runtime_digest IS NULL OR runtime_digest ~ '^sha256:[0-9a-f]{64}$'),
  ADD CONSTRAINT managed_environments_runtime_installed CHECK (runtime_spec IS NULL OR is_installed),
  ADD CONSTRAINT managed_environments_runtime_digest_pair CHECK ((runtime_spec IS NULL) = (runtime_digest IS NULL));
UPDATE mechane.managed_environments
  SET is_installed = true
  WHERE id = 'env_' || replace(workspace_id::text, '-', '');
CREATE OR REPLACE FUNCTION mechane.install_sandbox_environment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO mechane.managed_environments(id, workspace_id, creator_id, name, is_installed)
    VALUES ('env_' || replace(NEW.id::text, '-', ''), NEW.id, NEW.creator_id, 'mechane sandbox', true);
  RETURN NEW;
END;
$$;
`;
