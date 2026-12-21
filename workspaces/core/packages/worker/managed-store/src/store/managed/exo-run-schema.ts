/** One row per started exo run occurrence. The run bearer lives only in the tier's sealed vault credential. */
export const exoRunMigrationSql = `
CREATE TABLE mechane.exo_runs (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id) ON DELETE CASCADE,
  occurrence_id text NOT NULL CHECK (length(occurrence_id) BETWEEN 1 AND 128),
  run_id text NOT NULL,
  grant_id uuid NOT NULL,
  tier text NOT NULL CHECK (tier IN ('fast','deep')),
  deployment_id text NOT NULL,
  deployment_run_id text NOT NULL,
  session_id text NOT NULL,
  sealed_digest text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (workspace_id,occurrence_id)
);
CREATE INDEX exo_runs_by_tier ON mechane.exo_runs(workspace_id,tier,created_at DESC);`;
