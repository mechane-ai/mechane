import { Schema } from 'effect';
import type { CanonicalTables } from './collections.ts';
import type { ReadKind, ReadReceipt, ReadRequest } from './requests.ts';

class IncompleteRead extends Schema.TaggedError<IncompleteRead>()('IncompleteRead', { read: Schema.String }) {}

type WaitForRead = {
  readonly tables: CanonicalTables;
  readonly request: ReadRequest;
  readonly signal: AbortSignal;
  readonly refreshRead: () => Promise<unknown>;
};

type ReadSource = {
  readonly status: CanonicalTables['reads']['status'];
  readonly preload: () => Promise<unknown>;
  readonly subscribeChanges: (listener: () => void) => { readonly unsubscribe: () => void };
  readonly on: (type: 'health:change', listener: () => void) => () => void;
};

type ReadDefinition = { readonly tables: ReadonlyArray<keyof CanonicalTables>; readonly cardinality: 'one' | 'many' };

const readDefinitions = {
  exoWakeRequest: { tables: [], cardinality: 'one' },
  sharingPreview: { tables: [], cardinality: 'one' },
  exoImports: { tables: [], cardinality: 'one' },
  exoPairing: { tables: [], cardinality: 'one' },
  mcpConnections: { tables: [], cardinality: 'many' },
  sharingGrants: { tables: [], cardinality: 'many' },
  agents: { tables: ['managedAgents'], cardinality: 'many' },
  agent: { tables: ['managedAgents'], cardinality: 'one' },
  deployments: { tables: ['managedDeployments'], cardinality: 'many' },
  deploymentRuns: { tables: ['managedDeploymentRuns'], cardinality: 'many' },
  programs: { tables: [], cardinality: 'many' },
  program: { tables: [], cardinality: 'one' },
  programAccess: { tables: [], cardinality: 'one' },
  programRuns: { tables: [], cardinality: 'many' },
  routines: { tables: ['routines'], cardinality: 'many' },
  managedEnvironments: { tables: ['managedEnvironments'], cardinality: 'many' },
  managedFiles: { tables: ['managedFiles'], cardinality: 'many' },
  sessions: { tables: ['managedSessions'], cardinality: 'many' },
  session: { tables: ['managedSessions'], cardinality: 'one' },
  sessionComputer: { tables: [], cardinality: 'one' },
  threads: { tables: ['managedThreads'], cardinality: 'many' },
  sessionEvidence: { tables: ['sessionEvidence'], cardinality: 'many' },
  sessionArtifact: { tables: ['sessionEvidence'], cardinality: 'one' },
  sessionEvents: { tables: [], cardinality: 'many' },
  attention: { tables: [], cardinality: 'one' },
} as const satisfies Readonly<Record<ReadKind, ReadDefinition>>;

function hasReadRows(tables: CanonicalTables, receipt: ReadReceipt): boolean {
  const definition = readDefinitions[receipt.kind];

  if (definition.cardinality === 'one' && receipt.keys.length !== 1) {
    return false;
  }

  return definition.tables.every((name) => receipt.keys.every((key) => tables[name].has(key)));
}

type ReadDemand = Pick<WaitForRead, 'tables' | 'request'>;

function readSources({ tables, request }: ReadDemand): ReadonlyArray<ReadSource> {
  return [tables.reads, ...readDefinitions[request.kind].tables.map((name) => tables[name])];
}

/** Overlap native hydration with the server read. The table health subscriptions report native failures. */
export function preloadReadTables(demand: ReadDemand): void {
  const idle = readSources(demand).filter((source) => source.status === 'idle');

  if (idle.length > 0) {
    void Promise.allSettled(idle.map((source) => source.preload()));
  }
}

/** Cached coverage can satisfy readiness while its tab-owned network read refreshes. */
export async function waitForRead({ tables, request, signal, refreshRead }: WaitForRead): Promise<void> {
  signal.throwIfAborted();

  const sources = readSources({ tables, request });

  function isComplete(): boolean {
    const receipt = tables.reads.get(request.id);

    return receipt !== undefined && hasReadRows(tables, receipt);
  }

  const ready = Promise.withResolvers<void>();

  function check(): void {
    if (signal.aborted) {
      ready.reject(signal.reason);
    } else if (sources.some((source) => source.status === 'crashed')) {
      ready.reject(new IncompleteRead({ read: request.id }));
    } else if (sources.every((source) => source.status === 'ready') && isComplete()) {
      ready.resolve();
    }
  }

  const subscriptions = sources.map((source) => source.subscribeChanges(check));
  const healthSubscriptions = sources.map((source) => source.on('health:change', check));

  signal.addEventListener('abort', check, { once: true });
  check();

  async function refresh(): Promise<void> {
    await refreshRead();
    signal.throwIfAborted();

    if (!isComplete()) {
      throw new IncompleteRead({ read: request.id });
    }
  }

  try {
    await Promise.race([Promise.all(sources.map((source) => source.preload())), ready.promise]);
    signal.throwIfAborted();

    if (isComplete()) {
      return;
    }

    await Promise.race([ready.promise, refresh()]);
  } finally {
    signal.removeEventListener('abort', check);

    for (const subscription of subscriptions) {
      subscription.unsubscribe();
    }

    for (const unsubscribe of healthSubscriptions) {
      unsubscribe();
    }
  }
}
