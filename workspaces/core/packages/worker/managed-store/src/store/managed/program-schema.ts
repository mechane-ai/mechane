export const programMigrationSql = `
CREATE TABLE mechane.program_revisions (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL, revision text NOT NULL,
  parent_revision text, digest text NOT NULL, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,agent_id,name,revision),
  FOREIGN KEY (workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id),
  FOREIGN KEY (workspace_id,agent_id,name,parent_revision) REFERENCES mechane.program_revisions
);
CREATE INDEX program_history ON mechane.program_revisions(workspace_id,agent_id,name,created_at DESC);

CREATE TABLE mechane.programs (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL,
  head_revision text NOT NULL, active_revision text, updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,agent_id,name),
  FOREIGN KEY (workspace_id,agent_id,name,head_revision) REFERENCES mechane.program_revisions,
  FOREIGN KEY (workspace_id,agent_id,name,active_revision) REFERENCES mechane.program_revisions
);

CREATE TABLE mechane.program_runs (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL,
  mode text NOT NULL CHECK(mode IN ('test','live')), run_id text NOT NULL, revision text, grant_id uuid,
  PRIMARY KEY (workspace_id,agent_id,name,mode,run_id),
  FOREIGN KEY (workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id),
  FOREIGN KEY (workspace_id,agent_id,name,revision) REFERENCES mechane.program_revisions,
  CHECK ((mode='live')=(grant_id IS NOT NULL) AND (mode='live' OR revision IS NOT NULL))
);
CREATE INDEX program_tests ON mechane.program_runs(workspace_id,agent_id,name,revision) WHERE mode='test';

CREATE TABLE mechane.program_invocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL,
  mode text NOT NULL, run_id text NOT NULL, batch_id text, input_digest text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(), finished_at timestamptz,
  error text CHECK(error='execution_failed'), encrypted_output jsonb,
  UNIQUE NULLS NOT DISTINCT (workspace_id,agent_id,name,mode,run_id,batch_id),
  FOREIGN KEY (workspace_id,agent_id,name,mode,run_id) REFERENCES mechane.program_runs,
  CHECK (mode='live' OR batch_id IS NULL),
  CHECK (finished_at IS NOT NULL OR error IS NULL),
  CHECK ((encrypted_output IS NOT NULL)=(mode='live' AND finished_at IS NOT NULL AND error IS NULL))
);
CREATE INDEX program_activity ON mechane.program_invocations(workspace_id,agent_id,name,started_at DESC);
`;

export const programAccessMigrationSql = `
CREATE TABLE mechane.program_authors (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL,
  session_id text NOT NULL, principal_id uuid NOT NULL, can_activate boolean NOT NULL,
  PRIMARY KEY (workspace_id,session_id),
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,principal_id) REFERENCES mechane.memberships(workspace_id,principal_id) ON DELETE CASCADE
);
CREATE FUNCTION mechane.revoke_program_authors() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM mechane.program_authors WHERE workspace_id=OLD.workspace_id AND principal_id=OLD.principal_id;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_demoted_program_authors AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.revoke_program_authors();

CREATE TABLE mechane.program_execution_grants (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, name text NOT NULL,
  grant_id uuid NOT NULL REFERENCES mechane.exo_wake_grants(id) ON DELETE CASCADE,
  PRIMARY KEY (workspace_id,agent_id,name,grant_id),
  FOREIGN KEY (workspace_id,agent_id,name) REFERENCES mechane.programs
);

ALTER TABLE mechane.program_invocations ADD COLUMN expected_digest text;
CREATE INDEX program_live_runs ON mechane.program_runs(workspace_id,run_id) WHERE mode='live';
`;
