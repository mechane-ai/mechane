export const agentMigrationSql = `
CREATE TABLE mechane.managed_agents (
  id text PRIMARY KEY, workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id),
  creator_id uuid NOT NULL REFERENCES mechane.principals(id), runtime_id uuid NOT NULL UNIQUE,
  version integer NOT NULL CHECK (version >= 1), created_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds',now()),
  archived_at timestamptz, UNIQUE (workspace_id,id),
  FOREIGN KEY(workspace_id,runtime_id) REFERENCES mechane.mechs(workspace_id,id)
);
CREATE INDEX managed_agents_page ON mechane.managed_agents(workspace_id,created_at DESC,id DESC);
CREATE TABLE mechane.managed_agent_versions (
  agent_id text NOT NULL REFERENCES mechane.managed_agents(id), version integer NOT NULL CHECK (version >= 1),
  definition jsonb NOT NULL CHECK (jsonb_typeof(definition)='object'), updated_at timestamptz NOT NULL DEFAULT date_trunc('milliseconds',now()),
  PRIMARY KEY(agent_id,version)
);
ALTER TABLE mechane.managed_agents ADD FOREIGN KEY(id,version)
  REFERENCES mechane.managed_agent_versions(agent_id,version) DEFERRABLE INITIALLY DEFERRED;
`;

export const decoupleManagedAgentsMigrationSql = `
ALTER TABLE mechane.managed_agents ADD COLUMN daily_cap_micros bigint;
UPDATE mechane.managed_agents agent
SET daily_cap_micros = COALESCE(
  (SELECT legacy.daily_cap_micros FROM mechane.mechs legacy WHERE legacy.workspace_id = agent.workspace_id AND legacy.id = agent.runtime_id),
  (SELECT space.daily_cap_micros FROM mechane.workspaces space WHERE space.id = agent.workspace_id)
)
WHERE agent.daily_cap_micros IS NULL;
ALTER TABLE mechane.managed_agents
  ALTER COLUMN daily_cap_micros SET NOT NULL,
  ADD CHECK (daily_cap_micros BETWEEN 0 AND 9007199254740991);
ALTER TABLE mechane.managed_agents DROP CONSTRAINT IF EXISTS managed_agents_workspace_id_runtime_id_fkey;
ALTER TABLE mechane.managed_sessions DROP CONSTRAINT IF EXISTS managed_sessions_workspace_id_runtime_mech_id_fkey;
ALTER TABLE mechane.provider_attempts DROP CONSTRAINT IF EXISTS provider_attempts_workspace_id_mech_id_fkey;
`;
