export const exoWakeRequestMigrationSql = `
CREATE TABLE mechane.exo_wake_requests (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  session_id text NOT NULL,
  issuer_id uuid NOT NULL REFERENCES mechane.principals(id),
  login_key_id uuid NOT NULL REFERENCES mechane.api_keys(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '10 minutes',
  approved_at timestamptz,
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX exo_wake_requests_by_pending_issuer
  ON mechane.exo_wake_requests(workspace_id,issuer_id,expires_at) WHERE approved_at IS NULL;
CREATE INDEX exo_wake_requests_by_login ON mechane.exo_wake_requests(login_key_id);
CREATE INDEX exo_wake_requests_by_session ON mechane.exo_wake_requests(workspace_id,session_id);

CREATE FUNCTION mechane.expire_exo_wake_requests() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.exo_wake_requests SET expires_at=clock_timestamp()
    WHERE workspace_id=OLD.workspace_id AND issuer_id=OLD.principal_id
    AND approved_at IS NULL AND expires_at>clock_timestamp();
  RETURN NULL;
END $$;
CREATE TRIGGER expire_removed_owner_exo_wake_requests AFTER DELETE ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner') EXECUTE FUNCTION mechane.expire_exo_wake_requests();
CREATE TRIGGER expire_demoted_owner_exo_wake_requests AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.expire_exo_wake_requests();`;

// Existing rows take the short term without rewriting stored requests, grants, or expiration times.
export const exoWakeGrantDaysMigrationSql = `
ALTER TABLE mechane.exo_wake_requests
  ADD COLUMN grant_days integer NOT NULL DEFAULT 90 CHECK (grant_days IN (90,1095));
ALTER TABLE mechane.exo_wake_grants
  ADD COLUMN grant_days integer NOT NULL DEFAULT 90 CHECK (grant_days IN (90,1095));

-- A previous Worker still inserts the 90-day default. Reject it for a longer request
-- so its approval transaction rolls back instead of consuming the request at the wrong term.
CREATE FUNCTION mechane.check_exo_wake_grant_days() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM mechane.exo_wake_requests r WHERE r.id=NEW.id AND r.grant_days<>NEW.grant_days
  ) THEN
    RAISE EXCEPTION 'The wake grant duration must match its approval request';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_exo_wake_grant_days BEFORE INSERT ON mechane.exo_wake_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.check_exo_wake_grant_days();`;

// Rolling expansion. Existing grants use their issuance ID as the first revision. Old
// workers must never consume a renewal request by creating an independent grant.
export const exoWakeRenewalMigrationSql = `
ALTER TABLE mechane.exo_wake_requests ADD COLUMN renew_grant_id uuid, ADD COLUMN renew_revision uuid;
ALTER TABLE mechane.exo_wake_grants ADD COLUMN credential_revision uuid, ADD COLUMN command_digest text;
ALTER TABLE mechane.exo_wake_occurrences ADD COLUMN command_digest text, ADD COLUMN admission_id uuid;

CREATE FUNCTION mechane.prevent_exo_wake_renewal_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mechane.exo_wake_requests WHERE id=NEW.id AND renew_grant_id IS NOT NULL) THEN
    RAISE EXCEPTION 'A renewal must rotate the approved grant';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevent_exo_wake_renewal_insert BEFORE INSERT ON mechane.exo_wake_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.prevent_exo_wake_renewal_insert();

-- A worker that does not support direct execution must never fall back to model delivery.
CREATE FUNCTION mechane.check_exo_wake_command() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mechane.exo_wake_grants WHERE id=NEW.grant_id AND command_digest IS DISTINCT FROM NEW.command_digest) THEN
    RAISE EXCEPTION 'The wake command must match its grant';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_exo_wake_command BEFORE INSERT ON mechane.exo_wake_occurrences
  FOR EACH ROW EXECUTE FUNCTION mechane.check_exo_wake_command();`;
