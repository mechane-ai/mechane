import { managedUsageMigration } from '@mechane/authority-store';
import {
  approvalWindowMigrationSql,
  commandGrantPrincipalsMigrationSql,
  deploymentMigrationSql,
  exoImportBatchMigrationSql,
  exoImportSessionMigrationSql,
  exoPairingMigrationSql,
  exoRunAuthorityMigrationSql,
  exoRunConsentMigrationSql,
  exoRunMigrationSql,
  exoSkillAccessMigrationSql,
  exoWakeGrantDaysMigrationSql,
  exoWakeMigrationSql,
  exoWakeRenewalMigrationSql,
  exoWakeRequestMigrationSql,
  immutableEnvironmentMigrationSql,
  installedAdmissionMigrationSql,
  installedAllocationMigrationSql,
  installedDispatchMigrationSql,
  installedEnvironmentMigrationSql,
  installedRecoveryMigrationSql,
  managedOidcMigrationSql,
  mcpConnectionMigrationSql,
  memoryMigrationSql,
  personalEnvironmentMigrationSql,
  pluggableSandboxMigrationSql,
  programAccessMigrationSql,
  programMigrationSql,
  reviewClientMigrationSql,
  routineMigrationSql,
  sandboxNameMigrationSql,
  sharingMigrationSql,
  skillMigrationSql,
  vaultMigrationSql,
  workerMigrationSql,
} from '@mechane/managed-store';
import { agentMigrationSql, decoupleManagedAgentsMigrationSql } from './migrations/agent-schema.ts';
import { EARLY_RUNTIME_MIGRATIONS } from './migrations/early-runtime.ts';
import { INITIAL_MIGRATIONS } from './migrations/initial-schema.ts';
import { managedFilesAndCleanupMigrationSql } from './migrations/managed-files-and-cleanup.ts';
import { retireMechTablesMigrationSql, retireFinalMechTablesMigrationSql } from './migrations/retire-mech-tables.ts';
import { sessionMigrationSql } from './migrations/session-schema.ts';

export const DOMAIN_MIGRATIONS = [
  ...INITIAL_MIGRATIONS,
  ...EARLY_RUNTIME_MIGRATIONS,
  { version: 7, sql: `\nALTER TABLE mechane.oauth_states ADD COLUMN session_token_hash text;\n` },
  {
    version: 8,
    sql: `\nALTER TABLE mechane.mechs ADD COLUMN native_tools text[];
ALTER TABLE mechane.mech_revisions ADD COLUMN native_tools text[];\n`,
  },
  {
    version: 9,
    sql: [
      agentMigrationSql,
      workerMigrationSql,
      installedEnvironmentMigrationSql,
      sessionMigrationSql,
      skillMigrationSql,
      memoryMigrationSql,
      vaultMigrationSql,
      managedUsageMigration,
      managedOidcMigrationSql,
    ].join('\n'),
  },
  { version: 10, sql: installedAllocationMigrationSql },
  {
    version: 11,
    sql: `\nCREATE TABLE mechane.managed_installations (
  workspace_id uuid PRIMARY KEY REFERENCES mechane.workspaces(id),
  principal_id uuid NOT NULL UNIQUE REFERENCES mechane.principals(id)
);\n`,
  },
  {
    version: 12,
    sql: `
CREATE TABLE mechane.managed_command_grants (
  workspace_id uuid NOT NULL, agent_id text NOT NULL, principal_id uuid NOT NULL,
  access jsonb NOT NULL CHECK (jsonb_typeof(access)='object'),
  PRIMARY KEY (workspace_id,agent_id,principal_id),
  FOREIGN KEY (workspace_id,agent_id) REFERENCES mechane.managed_agents(workspace_id,id) ON DELETE CASCADE,
  FOREIGN KEY (workspace_id,principal_id) REFERENCES mechane.memberships(workspace_id,principal_id) ON DELETE CASCADE
);
`,
  },
  {
    version: 13,
    sql: `\nCREATE TABLE mechane.workspace_service_principals (
  workspace_id uuid NOT NULL REFERENCES mechane.workspaces(id),
  subject text NOT NULL,
  principal_id uuid NOT NULL UNIQUE REFERENCES mechane.principals(id),
  PRIMARY KEY (workspace_id,subject)
);\n`,
  },
  {
    version: 14,
    sql: `
CREATE FUNCTION mechane.workspace_allows_worker_effect(workspace uuid, installed boolean)
RETURNS boolean LANGUAGE sql VOLATILE SECURITY INVOKER AS $policy$
  SELECT EXISTS (
    SELECT 1 FROM mechane.workspaces space WHERE space.id=workspace
      AND NOT coalesce((space.policy->>'isSuspended')::boolean,false)
      AND (NOT installed OR coalesce((space.policy->>'hasSandboxes')::boolean,true))
    FOR SHARE OF space
  );
$policy$;
`,
  },
  { version: 15, sql: pluggableSandboxMigrationSql },
  { version: 16, sql: decoupleManagedAgentsMigrationSql },
  { version: 17, sql: retireMechTablesMigrationSql },
  { version: 18, sql: managedFilesAndCleanupMigrationSql },
  { version: 19, sql: retireFinalMechTablesMigrationSql },
  { version: 20, sql: routineMigrationSql },
  { version: 21, sql: personalEnvironmentMigrationSql },
  { version: 22, rollout: 'rolling', sql: deploymentMigrationSql },
  { version: 23, rollout: 'rolling', sql: sharingMigrationSql },
  {
    version: 24,
    rollout: 'rolling',
    sql: `ALTER TABLE mechane.sharing_grants ADD COLUMN duration_days integer NOT NULL DEFAULT 30;`,
  },
  { version: 25, rollout: 'rolling', sql: exoWakeMigrationSql },
  { version: 26, rollout: 'rolling', sql: exoWakeRequestMigrationSql },
  { version: 27, rollout: 'rolling', sql: exoWakeGrantDaysMigrationSql },
  { version: 28, rollout: 'rolling', sql: reviewClientMigrationSql },
  { version: 29, rollout: 'rolling', sql: approvalWindowMigrationSql },
  { version: 30, rollout: 'rolling', sql: sandboxNameMigrationSql },
  { version: 31, rollout: 'rolling', sql: immutableEnvironmentMigrationSql },
  { version: 32, rollout: 'rolling', sql: commandGrantPrincipalsMigrationSql },
  { version: 33, rollout: 'rolling', sql: exoWakeRenewalMigrationSql },
  { version: 34, rollout: 'rolling', sql: mcpConnectionMigrationSql },
  { version: 35, rollout: 'rolling', sql: exoImportSessionMigrationSql },
  { version: 36, rollout: 'rolling', sql: installedDispatchMigrationSql },
  { version: 37, rollout: 'rolling', sql: installedAdmissionMigrationSql },
  { version: 38, rollout: 'rolling', sql: exoImportBatchMigrationSql },
  { version: 39, rollout: 'rolling', sql: installedRecoveryMigrationSql },
  { version: 40, rollout: 'rolling', sql: exoSkillAccessMigrationSql },
  { version: 41, rollout: 'rolling', sql: programMigrationSql },
  { version: 42, rollout: 'rolling', sql: exoRunMigrationSql },
  { version: 43, rollout: 'rolling', sql: programAccessMigrationSql },
  { version: 44, rollout: 'rolling', sql: exoRunAuthorityMigrationSql },
  { version: 45, rollout: 'rolling', sql: exoRunConsentMigrationSql },
  { version: 46, rollout: 'rolling', sql: exoPairingMigrationSql },
  {
    version: 47,
    rollout: 'rolling',
    sql: `ALTER TABLE mechane.exo_wake_grants ADD COLUMN pairing_workspace text, ADD COLUMN pairing_check_at timestamptz;
      CREATE INDEX pending_exo_pairings ON mechane.exo_wake_grants(pairing_check_at)
        WHERE revoked_at IS NULL AND pairing_check_at IS NOT NULL;`,
  },
] as const;
