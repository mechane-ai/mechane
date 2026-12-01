/** Scheduled and on-demand deployment definitions, encrypted repository tokens, runs, and dispatch leases. */
export const deploymentMigrationSql = `
ALTER TABLE mechane.managed_sessions ADD COLUMN deployment_id text;
CREATE INDEX managed_sessions_deployment ON mechane.managed_sessions(workspace_id,deployment_id,created_at DESC,id) WHERE deployment_id IS NOT NULL;
CREATE TABLE mechane.managed_deployments (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  creator_id uuid NOT NULL REFERENCES mechane.principals(id),
  name text NOT NULL,
  description text,
  agent_id text NOT NULL,
  agent_version integer NOT NULL CHECK(agent_version > 0),
  environment_id text NOT NULL,
  vault_ids text[] NOT NULL DEFAULT '{}',
  initial_events jsonb NOT NULL CHECK(jsonb_typeof(initial_events) = 'array'),
  resources jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(resources) = 'array'),
  metadata jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(metadata) = 'object'),
  budget_cents numeric CHECK(budget_cents IS NULL OR (budget_cents > 0 AND budget_cents = trunc(budget_cents))),
  schedule_expression text,
  schedule_timezone text,
  jitter_seconds smallint NOT NULL DEFAULT 0 CHECK(jitter_seconds BETWEEN 0 AND 30),
  next_scheduled_at timestamptz,
  last_run_at timestamptz,
  status text NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'paused')),
  paused_reason jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  PRIMARY KEY(workspace_id, id),
  CHECK((schedule_expression IS NULL) = (schedule_timezone IS NULL)),
  CHECK((status = 'paused') = (paused_reason IS NOT NULL)),
  CHECK(archived_at IS NULL OR (status = 'active' AND paused_reason IS NULL))
);
CREATE INDEX managed_deployments_workspace_created ON mechane.managed_deployments(workspace_id, created_at DESC, id DESC);
CREATE INDEX managed_deployments_agent ON mechane.managed_deployments(workspace_id, agent_id, created_at DESC, id DESC);
CREATE INDEX managed_deployments_due ON mechane.managed_deployments(next_scheduled_at)
  WHERE archived_at IS NULL AND status = 'active' AND next_scheduled_at IS NOT NULL;
CREATE TABLE mechane.managed_deployment_git_tokens (
  workspace_id uuid NOT NULL,
  deployment_id text NOT NULL,
  resource_index integer NOT NULL CHECK(resource_index >= 0),
  url text NOT NULL,
  key_version text NOT NULL,
  nonce text NOT NULL,
  ciphertext text NOT NULL,
  PRIMARY KEY(workspace_id, deployment_id, resource_index),
  FOREIGN KEY(workspace_id, deployment_id) REFERENCES mechane.managed_deployments(workspace_id, id) ON DELETE CASCADE
);
CREATE TABLE mechane.managed_deployment_runs (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id) ON DELETE CASCADE,
  id text NOT NULL,
  deployment_id text NOT NULL,
  creator_id uuid NOT NULL REFERENCES mechane.principals(id),
  agent_id text NOT NULL,
  agent_version integer NOT NULL CHECK(agent_version > 0),
  trigger_type text NOT NULL CHECK(trigger_type IN ('schedule', 'manual')),
  scheduled_at timestamptz,
  session_id text,
  error jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, id),
  FOREIGN KEY(workspace_id, deployment_id) REFERENCES mechane.managed_deployments(workspace_id, id) ON DELETE CASCADE,
  CHECK((trigger_type = 'schedule') = (scheduled_at IS NOT NULL)),
  CHECK((session_id IS NOT NULL) <> (error IS NOT NULL))
);
CREATE INDEX managed_deployment_runs_workspace_created ON mechane.managed_deployment_runs(workspace_id, created_at DESC, id DESC);
CREATE INDEX managed_deployment_runs_deployment_created ON mechane.managed_deployment_runs(workspace_id, deployment_id, created_at DESC, id DESC);
CREATE UNIQUE INDEX managed_deployment_runs_schedule_once ON mechane.managed_deployment_runs(workspace_id, deployment_id, scheduled_at)
  WHERE scheduled_at IS NOT NULL;
CREATE TABLE mechane.managed_deployment_dispatches (
  workspace_id uuid NOT NULL,
  deployment_id text NOT NULL,
  scheduled_at timestamptz NOT NULL,
  dispatch_id uuid,
  dispatch_until timestamptz,
  state text NOT NULL CHECK(state IN ('pending', 'completed', 'cancelled')),
  retry_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id, deployment_id, scheduled_at),
  FOREIGN KEY(workspace_id, deployment_id) REFERENCES mechane.managed_deployments(workspace_id, id) ON DELETE CASCADE,
  CHECK((dispatch_id IS NULL) = (dispatch_until IS NULL))
);
CREATE INDEX managed_deployment_dispatches_pending ON mechane.managed_deployment_dispatches(retry_at)
  WHERE state = 'pending';
`;
