/** Private client requests and independently revocable, read-only grants for explicitly selected automations. */
export const sharingMigrationSql = `
CREATE TABLE mechane.sharing_requests (
  request_hash text PRIMARY KEY, client_id text NOT NULL, redirect_uri text NOT NULL,
  exo_workspace_id text NOT NULL, state text NOT NULL, code_challenge text NOT NULL,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes')
);
CREATE INDEX sharing_requests_expiry ON mechane.sharing_requests(expires_at);
CREATE TABLE mechane.sharing_grants (
  grant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), workspace_id uuid NOT NULL, principal_id uuid NOT NULL,
  agent_id text NOT NULL, client_id text NOT NULL, redirect_uri text NOT NULL, exo_workspace_id text NOT NULL,
  routine_ids uuid[] NOT NULL CHECK (cardinality(routine_ids) <= 100),
  deployment_ids text[] NOT NULL CHECK (cardinality(deployment_ids) <= 100),
  created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  code_hash text UNIQUE, code_challenge text, token_hash text UNIQUE,
  CHECK ((code_hash IS NOT NULL AND code_challenge IS NOT NULL AND token_hash IS NULL)
    OR (code_hash IS NULL AND code_challenge IS NULL AND token_hash IS NOT NULL)),
  FOREIGN KEY (workspace_id,principal_id) REFERENCES mechane.memberships(workspace_id,principal_id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX sharing_grants_owner ON mechane.sharing_grants(workspace_id,created_at DESC);
CREATE INDEX sharing_grants_expiry ON mechane.sharing_grants(expires_at);
-- Historical occurrences have no trustworthy creation time.
ALTER TABLE mechane.managed_routine_occurrences ADD COLUMN created_at timestamptz, ADD COLUMN scheduled_at timestamptz;
ALTER TABLE mechane.managed_routine_occurrences ALTER COLUMN created_at SET DEFAULT now();
CREATE INDEX managed_routine_occurrences_history ON mechane.managed_routine_occurrences
  (workspace_id,routine_id,created_at DESC NULLS LAST,occurrence_id DESC);`;
