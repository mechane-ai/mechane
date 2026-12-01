/** The calendar of planned wakes and the retained identities used to acknowledge session admission. */
export const routineMigrationSql = `
CREATE TABLE mechane.managed_routines (
  workspace_id uuid NOT NULL, routine_id uuid NOT NULL, session_id text NOT NULL, agent_id text NOT NULL,
  creator_id uuid NOT NULL REFERENCES mechane.principals(id), name text NOT NULL, instructions text NOT NULL,
  interval_minutes integer NOT NULL CHECK(interval_minutes BETWEEN 1 AND 525600), paused boolean NOT NULL DEFAULT false,
  next_due_at timestamptz, last_occurrence_id uuid, last_delivered_at timestamptz,
  PRIMARY KEY(workspace_id,routine_id),
  FOREIGN KEY(workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY(workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX managed_routines_due ON mechane.managed_routines(next_due_at) WHERE NOT paused;
CREATE TABLE mechane.managed_routine_occurrences (
  workspace_id uuid NOT NULL, routine_id uuid NOT NULL, occurrence_id uuid NOT NULL, manual boolean NOT NULL,
  dispatch_id uuid, dispatch_until timestamptz, CHECK ((dispatch_id IS NULL)=(dispatch_until IS NULL)),
  state text NOT NULL CHECK(state IN ('pending','admitted','cancelled')), retry_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(workspace_id,routine_id,occurrence_id),
  FOREIGN KEY(workspace_id,routine_id) REFERENCES mechane.managed_routines(workspace_id,routine_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX managed_routine_one_pending ON mechane.managed_routine_occurrences(workspace_id,routine_id) WHERE state='pending';
CREATE INDEX managed_routine_retries ON mechane.managed_routine_occurrences(retry_at) WHERE state='pending';`;
