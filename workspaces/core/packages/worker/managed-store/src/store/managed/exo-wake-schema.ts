export const exoWakeMigrationSql = `
CREATE TABLE mechane.exo_wake_grants (
  id uuid PRIMARY KEY,
  workspace_id uuid NOT NULL,
  session_id text NOT NULL,
  issuer_id uuid NOT NULL REFERENCES mechane.principals(id),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL DEFAULT clock_timestamp()+interval '90 days',
  revoked_at timestamptz,
  FOREIGN KEY (workspace_id,session_id) REFERENCES mechane.managed_sessions(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX exo_wake_grants_by_target ON mechane.exo_wake_grants(workspace_id,session_id);
CREATE INDEX exo_wake_grants_by_issuer ON mechane.exo_wake_grants(workspace_id,issuer_id);
CREATE TABLE mechane.exo_wake_occurrences (
  id uuid PRIMARY KEY,
  grant_id uuid NOT NULL REFERENCES mechane.exo_wake_grants(id) ON DELETE CASCADE,
  work_run_id uuid NOT NULL,
  admitted_at timestamptz
);

CREATE FUNCTION mechane.revoke_exo_wake_authority() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.exo_wake_grants SET revoked_at=clock_timestamp()
    WHERE workspace_id=OLD.workspace_id AND issuer_id=OLD.principal_id AND revoked_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_removed_owner_exo_wakes AFTER DELETE ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner') EXECUTE FUNCTION mechane.revoke_exo_wake_authority();
CREATE TRIGGER revoke_demoted_owner_exo_wakes AFTER UPDATE OF role ON mechane.memberships
  FOR EACH ROW WHEN (OLD.role='owner' AND NEW.role<>'owner') EXECUTE FUNCTION mechane.revoke_exo_wake_authority();`;

// Older Workers can still receive wakes and configure grants during rollout.
export const exoPairingMigrationSql = `
ALTER TABLE mechane.exo_wake_grants ADD COLUMN pairing_purpose text, ADD COLUMN paired_program text;

CREATE FUNCTION mechane.protect_exo_pairing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND OLD.pairing_purpose IS NOT NULL THEN
    IF (NEW.pairing_purpose,NEW.paired_program,NEW.credential_revision,NEW.token_hash,NEW.expires_at)
      IS DISTINCT FROM (OLD.pairing_purpose,OLD.paired_program,OLD.credential_revision,OLD.token_hash,OLD.expires_at)
      OR (NEW.sealed_revision IS NOT NULL AND NEW.sealed_revision IS DISTINCT FROM OLD.sealed_revision) THEN
      RAISE EXCEPTION 'A paired credential cannot change purpose or rotate';
    END IF;
    IF OLD.sealed_revision IS NOT NULL AND NEW.sealed_revision IS NULL THEN
      NEW.revoked_at := coalesce(NEW.revoked_at,clock_timestamp());
    END IF;
  END IF;

  IF NEW.pairing_purpose IS NULL AND NEW.paired_program IS NULL THEN RETURN NEW; END IF;
  IF NEW.command_digest IS NULL AND (
    (NEW.pairing_purpose='program' AND NEW.paired_program IS NOT NULL AND NEW.sealed_revision IS NULL)
    OR (NEW.pairing_purpose='sealed' AND NEW.paired_program IS NULL
      AND (NEW.sealed_revision IS NOT NULL OR NEW.revoked_at IS NOT NULL))
  ) THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Invalid paired credential scope';
END $$;
CREATE TRIGGER protect_exo_pairing BEFORE INSERT OR UPDATE ON mechane.exo_wake_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.protect_exo_pairing();

CREATE OR REPLACE FUNCTION mechane.check_exo_wake_command() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mechane.exo_wake_grants WHERE id=NEW.grant_id
    AND (pairing_purpose IS NOT NULL OR command_digest IS DISTINCT FROM NEW.command_digest)) THEN
    RAISE EXCEPTION 'The wake command must match its grant';
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION mechane.check_exo_program_pairing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM mechane.exo_wake_grants WHERE id=NEW.grant_id AND pairing_purpose IS NOT NULL
    AND (paired_program IS DISTINCT FROM NEW.name OR revoked_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'The program must match its pairing';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_exo_program_pairing BEFORE INSERT ON mechane.program_execution_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.check_exo_program_pairing();

CREATE FUNCTION mechane.revoke_exo_program_pairing() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE mechane.exo_wake_grants SET revoked_at=clock_timestamp()
    WHERE id=OLD.grant_id AND pairing_purpose='program' AND revoked_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER revoke_exo_program_pairing AFTER DELETE ON mechane.program_execution_grants
  FOR EACH ROW EXECUTE FUNCTION mechane.revoke_exo_program_pairing();

CREATE VIEW mechane.tested_program_revisions AS
SELECT p.workspace_id,p.agent_id,p.name,p.revision FROM mechane.program_runs p
JOIN mechane.program_invocations i USING(workspace_id,agent_id,name,mode,run_id)
WHERE p.mode='test' AND i.expected_digest IS NOT NULL AND i.finished_at IS NOT NULL AND i.error IS NULL;`;
