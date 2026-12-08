import type { ManagedAgentId, ManagedSessionId, WorkspaceId } from '@mechane/records';

type SessionConsolePage = {
  readonly origin: URL;
  readonly workspaceId: WorkspaceId;
  readonly agentId: ManagedAgentId;
  readonly sessionId: ManagedSessionId;
};

export function sessionConsolePage({ origin, workspaceId, agentId, sessionId }: SessionConsolePage): URL {
  const path = [
    '',
    'console',
    'workspaces',
    encodeURIComponent(workspaceId),
    'agents',
    encodeURIComponent(agentId),
    'sessions',
    encodeURIComponent(sessionId),
  ].join('/');

  return new URL(path, origin);
}
