import type { SlotNamespace } from '@mechane/agent-slot';
import type { ControlStore } from '@mechane/control-store';
import { InstalledProgressStatus, Readiness, SERVICE } from '@mechane/protocol';
import { RELEASE } from '@mechane/releases';
import { createOperationExecutor, requireWorkspaceMember } from '@mechane/runtime';
import type { AuthCaller, RuntimeConfiguration } from '@mechane/runtime';
import { Schema } from 'effect';
import { createApplication } from './application.ts';
import { authenticateRequest } from './auth/authenticate.ts';
import { createAuthHandler } from './auth/handler.ts';
import { limitPublicRequest } from './auth/limit-public-request.ts';
import { createExoProgramOperation } from './control/exo-program.ts';
import { createExoRunOperations } from './control/exo-run-start.ts';
import { deliverExoWake } from './control/exo-wake-delivery.ts';
import { deliverRoutine } from './control/routine-delivery.ts';
import { createExoImportOperations } from './exo-imports/operations.ts';
import { createProtocolHandler } from './http/protocol.ts';
import { createManagedGitHandler } from './managed/git.ts';
import { createManagedHandler } from './managed/handler.ts';
import type { ManagedRequest } from './managed/types.ts';
import { createCallback } from './mcp-connections/authorization.ts';
import { createMcpOperations } from './mcp-connections/operations.ts';
import type { Registry } from './mcp-connections/registry.ts';
import { createProgramOperations } from './programs/operations.ts';
import { createProgramService } from './programs/service.ts';
import type { ProgramBindings } from './programs/service.ts';
import { createReleaseHandler } from './releases/handler.ts';
import { createSandboxOwnersHandler } from './sandboxes/owners.ts';
import { destroyExternalSandboxSession } from './sandboxes/reconcile-installed.ts';
import type { ServerSettings } from './settings/server.ts';

type ServerInput = {
  readonly store: ControlStore;
  readonly sessions: Pick<SlotNamespace, 'getByName'>;
  readonly slots: Pick<SlotNamespace, 'getByName'>;
  readonly wakeInstalledCapacity: () => void;
  readonly wakeInstalledSession: ManagedRequest['wakeInstalledSession'];
  readonly scheduleSessionOpen: ManagedRequest['scheduleSessionOpen'];
  readonly workspaceFiles?: R2Bucket | undefined;
  readonly configuration: RuntimeConfiguration;
  readonly settings: ServerSettings;
  readonly programs: ProgramBindings;
  readonly runtimeRevision: string;
};

type ReadinessInput = Pick<ServerInput, 'store' | 'runtimeRevision' | 'configuration'>;

async function readReadiness({ store, runtimeRevision, configuration }: ReadinessInput) {
  const storageRevision = await store.schemaRevision();
  const installedProgress = await store.managed.installed.progressStatus().catch(() => InstalledProgressStatus.Unknown);
  const guestImageDigest = configuration.sandbox.guestImageDigest;
  const readiness = { release: RELEASE, runtimeRevision, storageRevision, installedProgress };

  if (guestImageDigest !== null) {
    return Schema.encodeSync(Readiness)({ ...readiness, guestImageDigest });
  }

  return Schema.encodeSync(Readiness)(readiness);
}

type CreateServerOperationsInput = Pick<
  ServerInput,
  | 'store'
  | 'sessions'
  | 'workspaceFiles'
  | 'configuration'
  | 'settings'
  | 'runtimeRevision'
  | 'programs'
  | 'scheduleSessionOpen'
> & { readonly registry: Registry };

function createServerOperations({
  store,
  sessions,
  workspaceFiles,
  configuration,
  settings,
  runtimeRevision,
  registry,
  programs: bindings,
  scheduleSessionOpen,
}: CreateServerOperationsInput) {
  const { authentication } = settings;
  const programs = createProgramService({ records: store.managed.programs, ...bindings });

  return createOperationExecutor({
    sessions,
    isRecoveryIssuer: ({ workspaceId, trustedIssuer }) => {
      if (workspaceId !== authentication.bootstrapWorkspaceId) {
        return false;
      }

      return settings.managedIdentity.issuers.some(
        (issuer) => issuer.issuer_url === trustedIssuer && issuer.trusted_source_group !== undefined,
      );
    },
    exoImports: createExoImportOperations({ store, configuration, workspaceFiles, keys: settings.exoImportKeys }),
    exoRuns: {
      ...createExoRunOperations({ store, sessions, configuration, scheduleSessionOpen }),
      invokeExoProgram: createExoProgramOperation(programs),
    },
    mcpConnections: createMcpOperations(registry),
    programs: createProgramOperations(programs),
    deliverExoWake: (target) => deliverExoWake({ store, sessions }, target),
    deliverRoutine: (workspaceId, routineId, occurrenceId) =>
      deliverRoutine({ store, sessions }, { workspaceId, routineId, occurrenceId }),
    store,
    configuration,
    authentication,
    health: () => ({ service: SERVICE, release: RELEASE }),
    readiness: async () => await readReadiness({ store, runtimeRevision, configuration }),
  });
}

export function createServer(server: ServerInput) {
  const { store, sessions, slots, workspaceFiles, configuration, settings } = server;
  const { wakeInstalledCapacity, wakeInstalledSession, scheduleSessionOpen } = server;
  const authentication = settings.authentication;

  async function authenticate(request: Request, peerAddress: string | null = null): Promise<AuthCaller> {
    return await authenticateRequest({ request, peerAddress, store, configuration: authentication });
  }

  const registry = {
    providers: settings.mcpProviders,
    origin: authentication.origin,
    settings: configuration.managedMcp,
    records: store.managed.mcpConnections,
  };
  const callback = createCallback({
    ...registry,
    authenticate,
    authorizeMembership: async (input) => await requireWorkspaceMember({ store, ...input }),
  });
  const executeOperation = createServerOperations({ ...server, registry });

  const git = createManagedGitHandler({ store, configuration });

  const managed = createManagedHandler({
    store,
    configuration,
    authentication,
    managedIdentity: settings.managedIdentity,
    sessions,
    slots,
    wakeInstalledSession,
    destroyInstalledSession: async (target) => {
      await destroyExternalSandboxSession({ store, configuration, ...target });

      const removedKeys = await store.managed.evidence.deleteBySession({
        workspaceId: target.workspaceId,
        sessionId: target.sessionId,
      });

      const bucket = workspaceFiles;

      if (bucket !== undefined && removedKeys.length > 0) {
        await bucket.delete([...removedKeys]);
      }
    },
    workspaceFiles,
    scheduleSessionOpen,
  });

  const protocol = createProtocolHandler({
    execute: async (request) => {
      const value = await executeOperation(request);

      if (
        request.name === 'setWorkspacePolicy' ||
        request.name === 'setWorkspaceDispatch' ||
        request.name === 'recoverWorkspaceDispatch'
      ) {
        wakeInstalledCapacity();
      }

      return value;
    },
    authenticate,
    authorizeMembership: async (input) => await requireWorkspaceMember({ store, ...input }),
    limitPublicRequest: async (name, peerAddress = null) =>
      await limitPublicRequest({ name, peerAddress, store, configuration: authentication }),
  });

  const owners = createSandboxOwnersHandler({ store, configuration });
  const auth = createAuthHandler({ store, configuration: authentication });
  const releases = createReleaseHandler({ origin: authentication.origin });

  return createApplication({
    isTrustedProxy: settings.isTrustedProxy,
    handlers: [git, managed, owners, auth, callback, protocol, releases],
    checkHealth: async () => await store.checkHealth(),
  });
}
