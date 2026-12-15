export const exoImportSessionMigrationSql = `
CREATE TABLE mechane.exo_import_sessions (
  workspace_id uuid NOT NULL,
  principal_id uuid NOT NULL REFERENCES mechane.principals(id),
  source_id uuid NOT NULL,
  exo_agent_id uuid NOT NULL,
  session_id text NOT NULL UNIQUE,
  file_id text NOT NULL REFERENCES mechane.managed_files(id),
  grant_id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  PRIMARY KEY (workspace_id,principal_id,source_id,exo_agent_id),
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);`;
