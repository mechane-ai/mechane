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

// Session IDs are already unique and required. Widening the assignment key preserves all existing rows.
export const exoImportBatchMigrationSql = `
ALTER TABLE mechane.exo_import_sessions
  ADD COLUMN batch_id uuid,
  DROP CONSTRAINT exo_import_sessions_pkey,
  DROP CONSTRAINT exo_import_sessions_session_id_key,
  ADD PRIMARY KEY (session_id),
  ADD CONSTRAINT exo_import_sessions_batch_key
    UNIQUE NULLS NOT DISTINCT (workspace_id,principal_id,source_id,exo_agent_id,batch_id);`;

// Older assignments keep their existing execution grants. Only new skill approvals set this column.
export const exoSkillAccessMigrationSql = `
ALTER TABLE mechane.exo_import_sessions ADD COLUMN skill_access jsonb;`;
