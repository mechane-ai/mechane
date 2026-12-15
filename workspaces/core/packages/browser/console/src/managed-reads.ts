import { readAfter } from '@mechane-ai/elements/feedback';
import type { PageRead } from '@mechane-ai/elements/feedback';
import { decodeSessionEvidenceArtifact } from '@mechane/console-data';
import type {
  ConsoleData,
  ManagedAgent,
  ManagedDeployment,
  ManagedDeploymentRun,
  ManagedEnvironment,
  ManagedSession,
  ManagedThread,
  ReadReceipt,
  ReadRequest,
  SessionEvidenceRow,
} from '@mechane/console-data';
import { useCollectionRead } from './reads.ts';

function single<Value>(rows: ReadonlyArray<{ readonly value: Value }>): Value | undefined {
  return rows[0]?.value;
}

function page<Value>(rows: ReadonlyArray<{ readonly value: Value }>, receipt: ReadReceipt) {
  return { items: rows.map((row) => row.value), next: receipt.nextPage ?? null };
}

export function useManagedAgents(data: ConsoleData, request: ReadRequest<'agents'>) {
  return useCollectionRead({ data, request, collection: data.collections.managedAgents, project: page<ManagedAgent> });
}

export function useManagedAgent(data: ConsoleData, request: ReadRequest<'agent'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedAgents,
    project: single<ManagedAgent>,
  });
}

export function useManagedSessions(data: ConsoleData, request: ReadRequest<'sessions'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedSessions,
    project: page<ManagedSession>,
  });
}

export function useManagedSession(data: ConsoleData, request: ReadRequest<'session'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedSessions,
    project: single<ManagedSession>,
  });
}

export function useManagedEnvironments(data: ConsoleData, request: ReadRequest<'managedEnvironments'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedEnvironments,
    project: page<ManagedEnvironment>,
  });
}

export function useManagedFiles(data: ConsoleData, request: ReadRequest<'managedFiles'>) {
  return useCollectionRead({ data, request, collection: data.collections.managedFiles, project: page });
}

export function useManagedDeployments(data: ConsoleData, request: ReadRequest<'deployments'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedDeployments,
    project: page<ManagedDeployment>,
  });
}

export function useManagedDeploymentRuns(data: ConsoleData, request: ReadRequest<'deploymentRuns'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedDeploymentRuns,
    project: page<ManagedDeploymentRun>,
  });
}

export function useManagedThreads(data: ConsoleData, request: ReadRequest<'threads'>) {
  return useCollectionRead({
    data,
    request,
    collection: data.collections.managedThreads,
    project: page<ManagedThread>,
  });
}

function capture(rows: ReadonlyArray<SessionEvidenceRow>) {
  const row = rows[0];

  return row === undefined ? undefined : decodeSessionEvidenceArtifact(row);
}

function captures(rows: ReadonlyArray<SessionEvidenceRow>, receipt: ReadReceipt) {
  return { items: rows.map(decodeSessionEvidenceArtifact), next: receipt.nextPage ?? null };
}

export function sessionPageRead<Data>(session: PageRead<ManagedSession>, child: PageRead<Data>): PageRead<Data> {
  return { ...readAfter<ManagedSession, Data>(session, () => child), resourceKey: child.resourceKey };
}

export function useSessionEvidence(data: ConsoleData, request: ReadRequest<'sessionEvidence'> | undefined) {
  return useCollectionRead({ data, request, collection: data.collections.sessionEvidence, project: captures });
}

export function useSessionArtifact(data: ConsoleData, request: ReadRequest<'sessionArtifact'> | undefined) {
  return useCollectionRead({ data, request, collection: data.collections.sessionEvidence, project: capture });
}
