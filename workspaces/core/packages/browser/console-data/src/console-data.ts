import { createConsoleManagedClient } from '@mechane/client/managed';
import {
  CONSOLE_STORAGE_OPERATION_TIMEOUT_MS,
  ConsoleStorageFailed,
  ConsoleStorageStage,
  createConsoleStorageLifecycle,
  discardConsoleStorage,
  openConsoleStorage,
} from '@mechane/console-cache';
import type { ConsoleStorageHealth } from '@mechane/console-cache';
import { MembershipRole } from '@mechane/protocol';
import type { Workspace } from '@mechane/protocol';
import { PrincipalId, WorkspaceId } from '@mechane/records';
import { DbClient } from '@tanstack/db';
import { QueryClient, QueryObserver } from '@tanstack/query-core';
import type { QueryFunctionContext, QueryKey } from '@tanstack/query-core';
import { Duration, MutableRef, Result, Schema } from 'effect';
import { createApi, readFailureScope } from './api.ts';
import type { Output } from './api.ts';
import {
  createCanonicalCollections,
  createCanonicalWriter,
  deleteRows,
  materializeCanonicalCollections,
  upsertRows,
} from './collections.ts';
import type { CanonicalWriter } from './collections.ts';
import { containsRemovedResource, purgeManagedResource } from './managed-access.ts';
import { createManagedCommands } from './managed-commands.ts';
import { ManagedResourceMismatch, ManagedSessionUnavailable } from './managed-errors.ts';
import type { ManagedAttention, ManagedHistoryPage } from './managed-reads.ts';
import { loadManagedAttention, loadManagedHistory, loadManagedRead } from './managed-reads.ts';
import { createReadDiagnostics } from './read-diagnostics.ts';
import { preloadReadTables, waitForRead } from './read-ready.ts';
import {
  decodeReadRequest,
  isArtifactRead,
  isManagedDetail,
  isSessionEvidenceRead,
  isTabRead,
  readRequests,
} from './requests.ts';
import type { ReadKind, ReadReceipt, ReadRequest, TabReadKind } from './requests.ts';
import { createRoutineCommands } from './routine-commands.ts';
import { loadRoutineRead } from './routine-reads.ts';
import {
  INVALIDATION_CHANNEL,
  INVALIDATION_KIND,
  publishScopeInvalidation,
  ScopeInvalidation,
} from './scope-invalidation.ts';
import type { InvalidationTarget } from './scope-invalidation.ts';
import type { ViewerSession } from './session.ts';
import { createSharingCommands } from './sharing-commands.ts';

const REFRESH_MS = Duration.toMillis('15 seconds');
const CACHE_MS = Duration.toMillis('1 minute');
const ACTIVITY_REFRESH_MS = Duration.toMillis('5 seconds');
// One preceding read can include its HTTP budget and two prepare/accept cache phases.
const READ_ADMISSION_PHASES = 5;
const READ_ADMISSION_TIMEOUT_MS = CONSOLE_STORAGE_OPERATION_TIMEOUT_MS * READ_ADMISSION_PHASES;
const CLEAR_SCOPE_TIMEOUT_MS = Duration.toMillis('3 seconds');

class UnsupportedReadDemand extends Schema.TaggedError<UnsupportedReadDemand>()('UnsupportedReadDemand', {}) {}
class ScopeAdmissionEnded extends Schema.TaggedError<ScopeAdmissionEnded>()('ScopeAdmissionEnded', {}) {}
class ReadAdmissionEnded extends Schema.TaggedError<ReadAdmissionEnded>()('ReadAdmissionEnded', {}) {}

type ReadObservation = { readonly subscribe: (listener: () => void) => () => void; readonly unsubscribe: () => void };

type ReadFailure = {
  readonly request: ReadRequest;
  readonly error: unknown;
  readonly signal: AbortSignal;
  /** Absent when the server failure determines its removal scope. */
  readonly failureScope?: ReturnType<typeof readFailureScope>;
  /** Absent when the originating failure should notify peer runtimes. */
  readonly shouldBroadcast?: boolean;
};

type ConsoleDataHealth = ConsoleStorageHealth & {
  readonly isDisposed: boolean;
  readonly isRevoked: boolean;
  /** Absent until this runtime observes a failure in local data handling. */
  readonly error?: unknown;
  readonly cleanupError?: unknown;
};

type CreateConsoleData = {
  readonly owner: ConsoleDataOwner;
  readonly origin: URL;
  readonly principalId: ViewerSession['principal']['id'];
  readonly workspace: Workspace;
  readonly signal: AbortSignal;
  readonly initialRequests: ReadonlyArray<ReadRequest>;
  readonly onSessionEnded: () => void;
};

/** Owns unfinished native cleanup across workspace replacement and sign-in changes. */
export function createConsoleDataOwner() {
  const lifecycle = createConsoleStorageLifecycle();

  return {
    async openStorage(input: Omit<Parameters<typeof openConsoleStorage>[0], 'lifecycle'>) {
      return await openConsoleStorage({ ...input, lifecycle });
    },
    trackCleanup: lifecycle.trackCleanup,
  };
}

export type ConsoleDataOwner = ReturnType<typeof createConsoleDataOwner>;

function readQueryKey(scope: string, request: ReadRequest): QueryKey {
  const owner = 'agentId' in request ? request.agentId : 'deploymentId' in request ? request.deploymentId : 'workspace';

  return [scope, 'read', request.kind, owner, request.id];
}

function readInterval(request: ReadRequest): number | false {
  switch (request.kind) {
    case 'agents':
    case 'managedEnvironments':
      return false;
    case 'exoWakeRequest':
    case 'sharingPreview':
    case 'mcpConnections':
    case 'sharingGrants':
    case 'agent':
    case 'deployments':
    case 'deploymentRuns':
    case 'routines':
    case 'managedFiles':
    case 'sessions':
    case 'session':
    case 'threads':
    case 'sessionEvidence':
    case 'sessionArtifact':
      return REFRESH_MS;
    case 'attention':
      return ACTIVITY_REFRESH_MS;
    case 'sessionEvents':
      return request.page === null && request.through === null ? ACTIVITY_REFRESH_MS : false;
  }
}

type WorkspaceOwner = {
  readonly channel: BroadcastChannel;
  readonly signal: AbortSignal;
  readonly revoke: () => void;
  readonly subscribeInvalidation: (listener: (event: MessageEvent<unknown>) => void) => () => void;
  readonly recover: (close: () => Promise<void>, requests: ReadonlyArray<ReadRequest>) => Promise<ConsoleData>;
};

function createWorkspaceOwner(options: CreateConsoleData): WorkspaceOwner {
  const lifetime = new AbortController();
  const signal = AbortSignal.any([options.signal, lifetime.signal]);

  signal.throwIfAborted();

  const invalidations = new Set<(event: MessageEvent<unknown>) => void>();
  const broadcast = Result.try(() => new BroadcastChannel(INVALIDATION_CHANNEL));

  if (Result.isFailure(broadcast)) {
    throw new ConsoleStorageFailed({
      stage: ConsoleStorageStage.Admission,
      reason: `Admission notifications are unavailable: ${String(broadcast.failure)}`,
    });
  }

  const channel = broadcast.success;

  channel.addEventListener('message', (event: MessageEvent<unknown>) => {
    // Admission revocation can remove all listeners during delivery.
    const recipients = [...invalidations];

    for (const listener of recipients) {
      listener(event);
    }
  });
  signal.addEventListener(
    'abort',
    () => {
      channel.close();
      invalidations.clear();
    },
    { once: true },
  );

  const owner: WorkspaceOwner = {
    channel,
    signal,
    revoke: () => lifetime.abort(),
    subscribeInvalidation: (listener: (event: MessageEvent<unknown>) => void) => {
      invalidations.add(listener);

      return () => invalidations.delete(listener);
    },
    async recover(close: () => Promise<void>, requests: ReadonlyArray<ReadRequest>): Promise<ConsoleData> {
      await close();

      return await openData({ ...options, initialRequests: requests }, owner);
    },
  };

  return owner;
}

/** Confirms current server admission before exposing local records for one cancelable scope. */
export async function createConsoleData(options: CreateConsoleData): Promise<ConsoleData> {
  const owner = createWorkspaceOwner(options);

  try {
    return await openData(options, owner);
  } catch (error) {
    owner.revoke();

    throw error;
  }
}

async function openData(options: CreateConsoleData, workspaceOwner: WorkspaceOwner): Promise<ConsoleData> {
  const { disposeForRecovery, ...runtime } = await createData(options, workspaceOwner);

  return {
    ...runtime,
    async recover(requests: ReadonlyArray<ReadRequest>): Promise<ConsoleData> {
      return await workspaceOwner.recover(disposeForRecovery, requests);
    },
  };
}

function createOwnerSignals() {
  const controllers = new Map<string, AbortController>();

  return {
    signal(key: string): AbortSignal {
      const existing = controllers.get(key);

      if (existing !== undefined) {
        return existing.signal;
      }

      const controller = new AbortController();

      controllers.set(key, controller);

      return controller.signal;
    },
    abort(key: string): void {
      const controller = controllers.get(key) ?? new AbortController();

      controllers.set(key, controller);
      controller.abort();
    },
    renew(key: string): void {
      if (controllers.get(key)?.signal.aborted === true) {
        controllers.set(key, new AbortController());
      }
    },
  };
}

async function createData(options: CreateConsoleData, workspaceOwner: WorkspaceOwner) {
  const { origin, principalId, workspace, onSessionEnded } = options;
  const scope = JSON.stringify([origin.origin, principalId, workspace.id]);

  const storageScope = {
    origin: origin.origin,
    principalId: PrincipalId.make(principalId),
    workspaceId: WorkspaceId.make(workspace.id),
  };

  const lifetime = new AbortController();
  const signal = AbortSignal.any([lifetime.signal, workspaceOwner.signal]);

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: REFRESH_MS, gcTime: CACHE_MS } },
  });

  const listeners = new Set<() => void>();
  const readListeners = new Set<() => void>();
  const readObservers = new Map<string, ReadObservation>();

  const removedManaged = new Map<
    string,
    { readonly resource: ReadRequest<'agent' | 'session'>; readonly error: unknown }
  >();

  const revokedReads = MutableRef.make(new Map<string, unknown>());
  const readLifetimes = createOwnerSignals();
  const pendingWrites = new Set<Promise<unknown>>();
  const pendingRevocations = MutableRef.make(new Map<string, Promise<void>>());
  const channel = workspaceOwner.channel;
  const cleanup = MutableRef.make<Promise<void> | undefined>(undefined);

  const state = MutableRef.make<{
    readonly health: ConsoleDataHealth;
    readonly localIssue: ConsoleStorageHealth['issue'];
    readonly localFailure: unknown;
    readonly cleanupFailure: unknown;
    readonly isClearing: boolean;
    readonly isPageHiding: boolean;
    readonly revocation: unknown;
    readonly cacheInvalidation: unknown;
  }>({
    health: { isDisposed: false, isRevoked: false },
    localIssue: undefined,
    localFailure: undefined,
    cleanupFailure: undefined,
    isClearing: false,
    isPageHiding: false,
    revocation: undefined,
    cacheInvalidation: undefined,
  });

  queryClient.mount();

  function notifyReads(): void {
    for (const listener of readListeners) {
      listener();
    }
  }

  function publishHealth(storage: ConsoleStorageHealth): void {
    const next = {
      isDisposed: state.current.health.isDisposed,
      isRevoked: state.current.health.isRevoked,
      error: state.current.localFailure,
      cleanupError: state.current.cleanupFailure,
    };

    const issue = state.current.localIssue ?? storage.issue;

    state.current = { ...state.current, health: issue === undefined ? next : { ...next, issue } };

    for (const listener of listeners) {
      listener();
    }
  }

  function reportLocalFailure(error: unknown): void {
    if (state.current.localIssue !== undefined || state.current.health.isDisposed) {
      return;
    }

    const failure = Schema.is(ConsoleStorageFailed)(error)
      ? error
      : new ConsoleStorageFailed({ stage: ConsoleStorageStage.Execute, reason: String(error) });

    globalThis.reportError(new Error(`Console cache failed during ${failure.stage}`));

    state.current = {
      ...state.current,
      localFailure: failure,
      localIssue: {
        kind: 'failed',
        message: 'The local cache could not be updated. Reopen this workspace to continue',
      },
    };

    lifetime.abort(failure);
    notifyReads();
    publishHealth(state.current.health);
    void closeFailedCache();
  }

  async function closeFailedCache(): Promise<void> {
    try {
      const { cache } = await initialized;

      await cache.dispose();
    } catch (error) {
      recordCleanupFailure(error);
    }
  }

  function invalidateCache(failure: ConsoleStorageFailed): void {
    if (state.current.health.isDisposed) {
      recordCleanupFailure(failure);

      return;
    }

    if (state.current.cacheInvalidation !== undefined) {
      return;
    }

    state.current = { ...state.current, cacheInvalidation: failure };

    if (failure.stage === ConsoleStorageStage.AccessChanged) {
      state.current = { ...state.current, revocation: failure };

      lifetime.abort(failure);
      workspaceOwner.revoke();
      notifyReads();
      onSessionEnded();

      return;
    }

    lifetime.abort(failure);
    reportLocalFailure(failure);
    notifyReads();
  }

  function broadcastInvalidation(target: InvalidationTarget): void {
    if (!workspaceOwner.signal.aborted) {
      const admittedPrincipalId = PrincipalId.make(principalId);

      publishScopeInvalidation({
        channel,
        invalidation: { origin: origin.origin, principalId: admittedPrincipalId, target },
      });
    }
  }

  function endSession(failure: unknown = new ScopeAdmissionEnded({}), shouldBroadcast = true): void {
    if (!state.current.health.isRevoked && shouldBroadcast) {
      broadcastInvalidation({ kind: INVALIDATION_KIND.Session });
    }

    state.current = { ...state.current, revocation: failure, health: { ...state.current.health, isRevoked: true } };

    lifetime.abort();
    workspaceOwner.revoke();
    notifyReads();
    void retireScopeCache();
    onSessionEnded();
  }

  async function retireScopeCache(): Promise<void> {
    const discarded = await discardConsoleStorage({
      origin: origin.origin,
      principalId: PrincipalId.make(principalId),
      workspaceId: WorkspaceId.make(workspace.id),
    });

    if (!discarded) {
      recordCleanupFailure(
        new ConsoleStorageFailed({
          stage: ConsoleStorageStage.Retire,
          reason: 'Revoked workspace data could not be retired',
        }),
      );
    }
  }

  function signalForRead(request: ReadRequest): AbortSignal {
    const signals = [signal, readLifetimes.signal(request.id)];

    if ('agentId' in request) {
      signals.push(readLifetimes.signal(readRequests.agent(request.agentId).id));

      if ('sessionId' in request) {
        signals.push(readLifetimes.signal(readRequests.session(request.agentId, request.sessionId).id));
      }
    }

    return AbortSignal.any(signals);
  }

  async function trackWrite<Value>(writing: Promise<Value>, writeSignal = signal): Promise<Value> {
    pendingWrites.add(writing);

    try {
      return await writing;
    } catch (error) {
      if (!writeSignal.aborted) {
        reportLocalFailure(error);
      }

      throw error;
    } finally {
      pendingWrites.delete(writing);
    }
  }

  const api = createApi(origin, signal, endSession);
  const workspaceId = WorkspaceId.make(workspace.id);

  const managedClient = createConsoleManagedClient({
    origin,
    workspaceId: workspace.id,
    signal,
    onSessionEnded: endSession,
  });

  async function readTabPage(request: ReadRequest<TabReadKind>, requestSignal: AbortSignal) {
    switch (request.kind) {
      case 'exoWakeRequest': {
        const wake = await api(
          'getExoWakeRequest',
          { workspaceId, sessionId: request.sessionId, requestId: request.requestId },
          requestSignal,
        );

        if (wake.agentId !== request.agentId || wake.requestId !== request.requestId) {
          throw new ManagedResourceMismatch({});
        }

        return wake;
      }
      case 'sharingPreview':
        return await api('previewSharingRequest', { requestId: request.requestId }, requestSignal);
      case 'mcpConnections':
        return await api('listMcpConnections', { workspaceId }, requestSignal);
      case 'sharingGrants':
        return await api('listSharingGrants', { workspaceId }, requestSignal);
      case 'attention':
        return await loadManagedAttention(managedClient, request, requestSignal);
      case 'sessionEvents':
        return await loadManagedHistory(managedClient, request, requestSignal);
    }
  }

  async function loadReceipt(context: QueryFunctionContext) {
    const id = context.queryKey[4];

    if (typeof id !== 'string') {
      throw new UnsupportedReadDemand({});
    }

    const request = decodeReadRequest(id);
    const requestSignal = AbortSignal.any([signalForRead(request), context.signal]);

    if (isTabRead(request)) {
      try {
        const page = await readTabPage(request, requestSignal);

        requestSignal.throwIfAborted();
        revokedReads.current.delete(request.id);

        return page;
      } catch (error) {
        await handleFailure({ request, error, signal: requestSignal });

        throw error;
      }
    }

    const { cache, writeRows, tables } = await initialized;
    const lock = JSON.stringify(['mechane-console-read', cache.generationId, request.id]);
    const admission = AbortSignal.any([requestSignal, AbortSignal.timeout(READ_ADMISSION_TIMEOUT_MS)]);

    async function loadScoped(scoped: ReadRequest<Exclude<ReadKind, TabReadKind>>): Promise<ReadReceipt> {
      const trackRows: CanonicalWriter = (input) => trackWrite(writeRows(input), input.signal);

      if (scoped.kind === 'routines') {
        const result = await loadRoutineRead({
          api,
          workspaceId,
          request: scoped,
          tables,
          signal: requestSignal,
          writeRows: trackRows,
        });

        if (Result.isFailure(result)) {
          throw result.failure;
        }

        return result.success;
      }

      return await loadManagedRead({
        client: managedClient,
        workspaceId,
        request: scoped,
        tables,
        signal: requestSignal,
        canList: (candidateId) => {
          switch (scoped.kind) {
            case 'agents':
              return !removedManaged.has(readRequests.agent(candidateId).id);
            case 'sessions':
              return !removedManaged.has(readRequests.session(scoped.agentId, candidateId).id);
            case 'sessionEvidence':
              return !revokedReads.current.has(
                readRequests.sessionArtifact(scoped.agentId, scoped.sessionId, candidateId).id,
              );
            case 'agent':
            case 'deployments':
            case 'deploymentRuns':
            case 'managedEnvironments':
            case 'managedFiles':
            case 'session':
            case 'sessionArtifact':
            case 'threads':
              return true;
          }
        },
        writeRows: trackRows,
      });
    }

    return await navigator.locks.request(lock, { signal: admission }, async () => {
      try {
        requestSignal.throwIfAborted();

        preloadReadTables({ tables, request });

        const receipt = await loadScoped(request);

        requestSignal.throwIfAborted();
        revokedReads.current.delete(request.id);
        removedManaged.delete(request.id);
        await trackWrite(
          writeRows({
            signal: requestSignal,
            collections: [tables.reads],
            write: () => upsertRows(tables.reads, [receipt]),
          }),
          requestSignal,
        );

        notifyReads();

        return Date.now();
      } catch (error) {
        await handleFailure({ request, error, signal: requestSignal });

        throw error;
      }
    });
  }

  function forgetTabReads(matches: (candidate: ReadRequest<TabReadKind>) => boolean): void {
    for (const cached of queryClient.getQueryCache().findAll()) {
      const id = cached.queryKey[4];

      if (typeof id === 'string') {
        const candidate = decodeReadRequest(id);

        if (isTabRead(candidate) && matches(candidate)) {
          cached.reset();
        }
      }
    }
  }

  async function handleFailure({
    request: failedRequest,
    error,
    signal: failureSignal,
    failureScope = readFailureScope(error),
    shouldBroadcast = true,
  }: ReadFailure): Promise<void> {
    const request = Schema.is(ManagedSessionUnavailable)(error)
      ? readRequests.session(error.agentId, error.sessionId)
      : failedRequest;

    if (!failureSignal.aborted || !shouldBroadcast) {
      switch (failureScope) {
        case 'scope':
          endSession(error);

          break;
        case undefined:
          break;
        case 'request':
          if (isSessionEvidenceRead(request)) {
            await invalidateArtifact({ request, error, shouldBroadcast });

            break;
          }

          if (isManagedDetail(request)) {
            removedManaged.set(request.id, { resource: request, error });
            forgetTabReads((candidate) => containsRemovedResource(candidate, request));
          }

          revokedReads.current.set(request.id, error);
          readLifetimes.abort(request.id);
          notifyReads();

          if (shouldBroadcast) {
            broadcastInvalidation({
              kind: INVALIDATION_KIND.Read,
              workspaceId: WorkspaceId.make(workspace.id),
              readId: request.id,
            });
          }

          try {
            if (isManagedDetail(request)) {
              const { tables, writeRows } = await initialized;
              const purge = purgeManagedResource({ removed: request, tables, writeRows, signal });

              pendingRevocations.current.set(request.id, purge);
              await purge;

              const refreshParent =
                request.kind === 'agent' ? refreshKind('agents') : refreshKind('sessions', request.agentId);

              void Promise.allSettled([refreshParent]);
            } else {
              await deleteReceipts([request.id]);
            }
          } catch (localFailure) {
            await discardFailedPurge(localFailure);
          }

          break;
      }
    }
  }

  async function initialize() {
    const [currentPrincipal, currentWorkspaces] = await Promise.all([
      api('showPrincipal', {}),
      api('listWorkspaces', {}),
    ]);

    signal.throwIfAborted();

    const hasPrincipal = currentPrincipal.principal.id === principalId;
    const admittedWorkspace = currentWorkspaces.workspaces.find((candidate) => candidate.id === workspace.id);

    if (!hasPrincipal || admittedWorkspace === undefined) {
      const failure = new ScopeAdmissionEnded({});

      endSession(failure);

      throw failure;
    }

    const db = new DbClient();

    const storage = await options.owner.openStorage({
      ...storageScope,
      hasOperatorAccess: admittedWorkspace.role === MembershipRole.Owner,
      signal,
      onInvalidated: invalidateCache,
    });

    async function closeInitialization(): Promise<void> {
      try {
        await db.cleanup();
      } catch (cleanupError) {
        recordCleanupFailure(cleanupError);
      } finally {
        try {
          if (state.current.health.isRevoked || state.current.isClearing) {
            await storage.discard();
          }
        } finally {
          await storage.dispose();
        }
      }
    }

    try {
      signal.throwIfAborted();
      publishHealth(storage.readHealth());

      const canonical = createCanonicalCollections(scope, storage.persistence);
      const tables = materializeCanonicalCollections(db, canonical);

      const receipts = tables.reads;

      const writeRows = createCanonicalWriter({
        db,
        generationId: storage.generationId,
        retire: async (error) => {
          state.current = { ...state.current, isClearing: true };

          reportLocalFailure(error);
          invalidateCache(
            new ConsoleStorageFailed({ stage: ConsoleStorageStage.CanonicalCommit, reason: String(error) }),
          );
          await storage.discard();
        },
      });

      const unsubscribeStorage = storage.subscribeHealth(() => publishHealth(storage.readHealth()));

      const unsubscribeTables = Object.values(tables).map((table) =>
        table.on('health:change', () => {
          if (table.health.hasErrors) {
            reportLocalFailure(table.health.error ?? table.health.failureReason);
          }
        }),
      );

      return {
        db,
        writeRows,
        tables,
        collections: canonical,
        receipts,
        workspace: admittedWorkspace,
        cache: storage,
        unsubscribeStorage,
        unsubscribeTables,
      };
    } catch (error) {
      const closing = options.owner.trackCleanup(storageScope, closeInitialization());

      try {
        await awaitCleanup(closing, storage.dispose);
      } catch (cleanupError) {
        recordCleanupFailure(cleanupError);
      }

      throw error;
    }
  }

  async function startRuntime() {
    try {
      return await initialize();
    } catch (error) {
      if (!signal.aborted && readFailureScope(error) === 'scope') {
        endSession(error);
      }

      lifetime.abort();
      queryClient.unmount();
      await queryClient.cancelQueries();
      queryClient.clear();
      unsubscribeInvalidation();

      if (state.current.health.isRevoked) {
        const discarded = await discardConsoleStorage({
          origin: origin.origin,
          principalId: PrincipalId.make(principalId),
          workspaceId: WorkspaceId.make(workspace.id),
        });

        if (!discarded) {
          reportLocalFailure(error);
        }
      }

      throw error;
    }
  }

  const initialized = startRuntime();

  const unsubscribeInvalidation = workspaceOwner.subscribeInvalidation(receiveInvalidation);

  const runtime = await initialized;

  for (const request of options.initialRequests) {
    void Promise.allSettled([queryClient.query({ queryKey: readQueryKey(scope, request), queryFn: loadReceipt })]);
  }

  async function deleteReceipts(keys: ReadonlyArray<string>): Promise<void> {
    const { writeRows, receipts } = await initialized;

    await writeRows({ signal, collections: [receipts], write: () => deleteRows(receipts, keys) });
  }

  async function invalidateArtifact({
    request,
    error,
    shouldBroadcast,
  }: {
    readonly error: unknown;
    readonly request: ReadRequest<'sessionArtifact' | 'sessionEvidence'>;
    readonly shouldBroadcast: boolean;
  }): Promise<void> {
    const { receipts } = await initialized;

    const queryIds = queryClient
      .getQueryCache()
      .findAll()
      .flatMap((query) => (typeof query.queryKey[4] === 'string' ? [query.queryKey[4]] : []));

    const knownIds = new Set([request.id, ...queryIds, ...[...receipts.values()].map((receipt) => receipt.id)]);

    const affected = [...knownIds]
      .map((id) => decodeReadRequest(id))
      .filter((candidate) => isArtifactRead({ candidate, artifact: request }));

    revokedReads.current = new Map([
      ...revokedReads.current,
      ...affected.map((candidate) => [candidate.id, error] as const),
    ]);

    for (const candidate of affected) {
      readLifetimes.abort(candidate.id);
    }

    notifyReads();

    if (shouldBroadcast) {
      broadcastInvalidation({
        kind: INVALIDATION_KIND.Read,
        workspaceId: WorkspaceId.make(workspace.id),
        readId: request.id,
      });
    }

    const revocation = revokeArtifact(request);

    pendingRevocations.current = new Map([
      ...pendingRevocations.current,
      ...affected.map((candidate) => [candidate.id, revocation] as const),
    ]);

    await revocation;
  }

  async function revokeArtifact(request: ReadRequest<'sessionArtifact' | 'sessionEvidence'>): Promise<void> {
    try {
      await Promise.allSettled(pendingWrites);

      const { writeRows, tables, receipts } = await initialized;

      await writeRows({
        signal,
        collections: [tables.sessionEvidence, receipts],
        write: () => {
          const removed = [...tables.sessionEvidence.values()].filter((row) => {
            if (row.agentId !== request.agentId || row.sessionId !== request.sessionId) {
              return false;
            }

            return request.kind === 'sessionEvidence' || row.value.artifact_id === request.artifactId;
          });

          deleteRows(
            tables.sessionEvidence,
            removed.map((row) => row.key),
          );

          const keys = [...receipts.values()]
            .filter((receipt) => isArtifactRead({ candidate: decodeReadRequest(receipt.id), artifact: request }))
            .map((receipt) => receipt.id);

          deleteRows(receipts, keys);
        },
      });
    } catch (error) {
      await discardFailedPurge(error);
    }
  }

  async function discardFailedPurge(error: unknown): Promise<void> {
    state.current = { ...state.current, isClearing: true };

    reportLocalFailure(error);
    invalidateCache(new ConsoleStorageFailed({ stage: ConsoleStorageStage.Retire, reason: String(error) }));

    const { cache } = await initialized;

    try {
      await cache.discard();
    } catch (failure) {
      recordCleanupFailure(failure);
    }
  }

  async function refreshActive(request: ReadRequest): Promise<void> {
    if (!signal.aborted) {
      await queryClient.invalidateQueries({
        queryKey: readQueryKey(scope, request),
        exact: true,
        refetchType: 'active',
      });
    }
  }

  async function refreshKind(kind: ReadKind, agentId?: string): Promise<void> {
    if (!signal.aborted) {
      const queryKey: QueryKey = agentId === undefined ? [scope, 'read', kind] : [scope, 'read', kind, agentId];

      await queryClient.invalidateQueries({ queryKey, refetchType: 'active' });
    }
  }

  function observeRead(request: ReadRequest): ReadObservation {
    const subscribers = new Set<() => void>();

    const observer = new QueryObserver(queryClient, {
      queryKey: readQueryKey(scope, request),
      queryFn: loadReceipt,
      enabled: () => !signalForRead(request).aborted,
      refetchOnWindowFocus: true,
      refetchInterval: readInterval(request),
    });

    const unsubscribe = observer.subscribe(() => {
      for (const subscriber of subscribers) {
        subscriber();
      }
    });

    const observation: ReadObservation = {
      subscribe(listener) {
        subscribers.add(listener);
        readListeners.add(listener);

        return () => {
          subscribers.delete(listener);
          readListeners.delete(listener);

          if (subscribers.size === 0) {
            unsubscribe();
            readObservers.delete(request.id);
          }
        };
      },
      unsubscribe,
    };

    readObservers.set(request.id, observation);

    return observation;
  }

  async function closeRuntime(): Promise<void> {
    state.current = { ...state.current, health: { ...state.current.health, isDisposed: true } };

    lifetime.abort();
    queryClient.unmount();
    runtime.unsubscribeStorage();

    for (const observation of readObservers.values()) {
      observation.unsubscribe();
    }

    readObservers.clear();

    for (const unsubscribe of runtime.unsubscribeTables) {
      unsubscribe();
    }

    async function closeCollections(): Promise<void> {
      await queryClient.cancelQueries();
      await Promise.allSettled([...pendingWrites, ...pendingRevocations.current.values()]);
      await runtime.db.cleanup();
    }

    try {
      await closeCollections();
    } catch (error) {
      recordCleanupFailure(error);
    } finally {
      queryClient.clear();

      try {
        if (state.current.health.isRevoked || state.current.isClearing) {
          await runtime.cache.discard();
        }
      } finally {
        await runtime.cache.dispose({ isPageHide: state.current.isPageHiding });
      }
    }
  }

  function recordCleanupFailure(error: unknown): void {
    if (state.current.cleanupFailure !== undefined) {
      return;
    }

    const failure = Schema.is(ConsoleStorageFailed)(error)
      ? error
      : new ConsoleStorageFailed({ stage: ConsoleStorageStage.Close, reason: String(error) });

    if (state.current.isPageHiding && failure.stage === ConsoleStorageStage.Close) {
      return;
    }

    globalThis.reportError(new Error(`Console cache failed during ${failure.stage}`));

    state.current = {
      ...state.current,
      cleanupFailure: failure,
      localFailure: state.current.localFailure ?? failure,
      localIssue: state.current.localIssue ?? {
        kind: 'failed',
        message: 'The local cache could not be closed cleanly',
      },
    };

    publishHealth(state.current.health);
  }

  async function awaitCleanup(operation: Promise<void>, close: () => Promise<void>): Promise<void> {
    const expired = Promise.withResolvers<never>();

    async function closeAfterDeadline(): Promise<void> {
      try {
        await close();
      } catch (error) {
        recordCleanupFailure(error);
      }
    }

    const deadline = setTimeout(() => {
      const failure = new ConsoleStorageFailed({
        stage: ConsoleStorageStage.Close,
        reason: 'The previous workspace is still closing. Try again after it closes',
      });

      void closeAfterDeadline();
      expired.reject(failure);
    }, CONSOLE_STORAGE_OPERATION_TIMEOUT_MS);

    try {
      return await Promise.race([operation, expired.promise]);
    } finally {
      clearTimeout(deadline);
    }
  }

  async function waitForCleanup(): Promise<void> {
    cleanup.current ??= options.owner.trackCleanup(storageScope, closeRuntime());

    await awaitCleanup(cleanup.current, () => runtime.cache.dispose({ isPageHide: state.current.isPageHiding }));
  }

  async function dispose(disposeOptions?: { readonly isPageHide?: boolean }): Promise<void> {
    if (disposeOptions?.isPageHide === true) {
      state.current = { ...state.current, isPageHiding: true };
    }

    unsubscribeInvalidation();

    try {
      await waitForCleanup();
    } catch (error) {
      recordCleanupFailure(error);
    }
  }

  async function disposeForRecovery(): Promise<void> {
    await waitForCleanup();
  }

  async function clearScope(): Promise<void> {
    state.current = {
      ...state.current,
      isClearing: true,
      revocation: new ScopeAdmissionEnded({}),
      health: { ...state.current.health, isRevoked: true },
    };

    broadcastInvalidation({ kind: INVALIDATION_KIND.Session });
    workspaceOwner.revoke();
    notifyReads();
    void retireScopeCache();

    const forced = Promise.withResolvers<void>();

    async function forceDiscard(): Promise<void> {
      try {
        await runtime.cache.discard();
      } catch (error) {
        reportLocalFailure(error);
      } finally {
        forced.resolve();
      }
    }

    const deadline = setTimeout(() => {
      void forceDiscard();
    }, CLEAR_SCOPE_TIMEOUT_MS);

    try {
      await Promise.race([dispose(), forced.promise]);
    } finally {
      clearTimeout(deadline);
    }
  }

  function receiveInvalidation(event: MessageEvent<unknown>): void {
    const decoded = Schema.decodeUnknownResult(ScopeInvalidation)(event.data);

    if (Result.isFailure(decoded) || decoded.success.origin !== origin.origin) {
      return;
    }

    if ('principalId' in decoded.success && decoded.success.principalId !== principalId) {
      return;
    }

    const { target } = decoded.success;

    if (target.kind === INVALIDATION_KIND.Session) {
      state.current = { ...state.current, isClearing: true };

      endSession(new ScopeAdmissionEnded({}), false);
      void Promise.allSettled([initialized.then(() => dispose())]);

      return;
    }

    if (target.workspaceId !== workspace.id) {
      return;
    }

    const failure = new ReadAdmissionEnded({});

    const decodedRequest = Result.try(() => decodeReadRequest(target.readId));

    if (Result.isSuccess(decodedRequest)) {
      void Promise.allSettled([
        handleFailure({
          request: decodedRequest.success,
          error: failure,
          signal,
          failureScope: 'request',
          shouldBroadcast: false,
        }),
      ]);
    }
  }

  function readRevocation(request: ReadRequest): unknown {
    if (state.current.revocation !== undefined) {
      return state.current.revocation;
    }

    const receipt = runtime.receipts.get(request.id);

    for (const { resource, error } of removedManaged.values()) {
      if (containsRemovedResource(request, resource, receipt)) {
        return error;
      }
    }

    return revokedReads.current.get(request.id);
  }

  return {
    scope,
    db: runtime.db,
    collections: runtime.collections,
    workspace: runtime.workspace,
    diagnostics: createReadDiagnostics(queryClient),
    reads: readRequests,
    mcp: {
      list: (request: ReadRequest<'mcpConnections'>) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<Output<'listMcpConnections'>>(readQueryKey(scope, request))
          : undefined,
      authorize: (id: string, allowedTools: readonly [string, ...ReadonlyArray<string>]) =>
        api('authorizeMcpConnection', { workspaceId, id, allowedTools }),
      async disconnect(id: string) {
        const result = await api('disconnectMcpConnection', { workspaceId, id });

        forgetTabReads((request) => request.kind === 'mcpConnections');
        void Promise.allSettled([refreshKind('mcpConnections')]);

        return result;
      },
      read: (id: string, tool: string, input: Readonly<Record<string, unknown>>, requestSignal: AbortSignal) =>
        api('readMcpConnection', { workspaceId, id, tool, input }, requestSignal),
    },
    sharing: {
      ...createSharingCommands({ api, workspaceId, refreshKind }),
      preview: (request: ReadRequest<'sharingPreview'>) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<Output<'previewSharingRequest'>>(readQueryKey(scope, request))
          : undefined,
      grants: (request: ReadRequest<'sharingGrants'>) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<Output<'listSharingGrants'>>(readQueryKey(scope, request))
          : undefined,
    },
    routines: {
      ...createRoutineCommands({ api, workspaceId, refreshKind }),
      wakeRequest: (request: ReadRequest<'exoWakeRequest'>) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<Output<'getExoWakeRequest'>>(readQueryKey(scope, request))
          : undefined,
    },
    managed: createManagedCommands({
      client: managedClient,
      signal,
      attention: (request) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<ManagedAttention>(readQueryKey(scope, request))
          : undefined,
      history: (request) =>
        !signal.aborted && readRevocation(request) === undefined
          ? queryClient.getQueryData<ManagedHistoryPage>(readQueryKey(scope, request))
          : undefined,
      signalForRead,
      refreshKind,
      refresh: refreshActive,
      onFailure: (request, error, failureSignal) => handleFailure({ request, error, signal: failureSignal }),
    }),
    readStatus(request: ReadRequest) {
      return queryClient.getQueryState<number | ManagedHistoryPage | ManagedAttention>(readQueryKey(scope, request));
    },
    readRevocation,
    isReadRevoked: (request: ReadRequest) => readRevocation(request) !== undefined,
    subscribeReadStatus(id: ReadRequest['id'], onChange: () => void): () => void {
      const request = decodeReadRequest(id);
      const observation = readObservers.get(request.id) ?? observeRead(request);

      return observation.subscribe(onChange);
    },
    readHealth(): ConsoleDataHealth {
      return state.current.health;
    },
    subscribeHealth(onChange: () => void): () => void {
      listeners.add(onChange);

      return () => {
        listeners.delete(onChange);
      };
    },
    async refresh(request: ReadRequest): Promise<void> {
      signal.throwIfAborted();

      if ('agentId' in request) {
        const parents = [
          readRequests.agent(request.agentId),
          ...('sessionId' in request ? [readRequests.session(request.agentId, request.sessionId)] : []),
        ];

        for (const parent of parents) {
          if (parent.id !== request.id && removedManaged.has(parent.id)) {
            await pendingRevocations.current.get(parent.id);
            readLifetimes.renew(parent.id);
            await queryClient.query({ queryKey: readQueryKey(scope, parent), queryFn: loadReceipt, staleTime: 0 });
          }
        }
      }

      await pendingRevocations.current.get(request.id);
      readLifetimes.renew(request.id);

      await queryClient.query({ queryKey: readQueryKey(scope, request), queryFn: loadReceipt, staleTime: 0 });
    },
    async ready(request: ReadRequest, abort?: AbortSignal): Promise<void> {
      const resourceSignal = signalForRead(request);
      const demandSignal = abort === undefined ? resourceSignal : AbortSignal.any([resourceSignal, abort]);

      if (isTabRead(request)) {
        demandSignal.throwIfAborted();
        await queryClient.query({ queryKey: readQueryKey(scope, request), queryFn: loadReceipt });
        demandSignal.throwIfAborted();

        return;
      }

      await waitForRead({
        tables: runtime.tables,
        request,
        signal: demandSignal,
        refreshRead: () =>
          queryClient.query({ queryKey: readQueryKey(scope, request), queryFn: loadReceipt, staleTime: 0 }),
      });
    },
    clearScope,
    dispose,
    disposeForRecovery,
  };
}

/** Owns native collections, exact read demands, commands, and cleanup for one admitted workspace. */
export type ConsoleData = Omit<Awaited<ReturnType<typeof createData>>, 'disposeForRecovery'> & {
  readonly recover: (requests: ReadonlyArray<ReadRequest>) => Promise<ConsoleData>;
};
