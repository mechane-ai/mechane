import type { CredentialKeyring, StoreContext } from '@mechane/authority-store';
import { createManagedAgentStore } from './agents.ts';
import { createManagedDeploymentStore } from './deployments.ts';
import { createManagedEvidenceStore } from './evidence-store.ts';
import { createExoImportStore } from './exo-import-grant.ts';
import { createExoImportSessionStore } from './exo-import-sessions.ts';
import { createExoRunStore } from './exo-runs.ts';
import { createExoWakeRequestStore } from './exo-wake-requests.ts';
import { createExoWakeStore } from './exo-wakes.ts';
import { createManagedFileStore } from './files.ts';
import { createInstalledCommandAccess } from './installed-command-access.ts';
import { createInstalledDispatchStore } from './installed-dispatch.ts';
import { createInstalledEnvironmentStore } from './installed-environment.ts';
import { installedProgressStatus, observeInstalledProgress } from './installed-progress.ts';
import { createMcpConnectionStore } from './mcp-connections.ts';
import { createManagedMemoryStore } from './memory.ts';
import { createProgramStore } from './programs.ts';
import { createReviewClientPairStore } from './review-client-pairs.ts';
import { createRoutineStore } from './routines.ts';
import { createManagedSessionStore } from './sessions.ts';
import { createSharingStore } from './sharing-grants.ts';
import { createManagedSkillStore } from './skills.ts';
import { createManagedVaultStore } from './vault-store.ts';
import { createManagedWorkerStore } from './work-store.ts';

export function createManagedCatalog(context: StoreContext, keyring: CredentialKeyring) {
  return {
    installed: {
      ...createInstalledEnvironmentStore(context),
      dispatch: createInstalledDispatchStore(context),
      progressStatus: () => installedProgressStatus(context),
      observeProgress: (input: Parameters<typeof observeInstalledProgress>[1]) =>
        observeInstalledProgress(context, input),
      commandAccess: createInstalledCommandAccess(context, keyring),
    },
    agents: createManagedAgentStore(context),
    deployments: createManagedDeploymentStore(context, keyring),
    evidence: createManagedEvidenceStore(context),
    files: createManagedFileStore(context),
    programs: createProgramStore({ context, keyring }),
    routines: createRoutineStore(context),
    exoImportSessions: createExoImportSessionStore(context, keyring),
    exoImports: createExoImportStore(context, keyring),
    exoWakes: createExoWakeStore(context),
    exoRuns: createExoRunStore(context, keyring),
    reviewClientPairs: createReviewClientPairStore(context),
    exoWakeRequests: createExoWakeRequestStore(context),
    sessions: createManagedSessionStore(context, keyring),
    worker: createManagedWorkerStore(context),
    mcpConnections: createMcpConnectionStore(context, keyring),
    memory: createManagedMemoryStore(context),
    sharing: createSharingStore(context),
    skills: createManagedSkillStore(context),
    vaults: createManagedVaultStore(context, keyring),
  };
}
