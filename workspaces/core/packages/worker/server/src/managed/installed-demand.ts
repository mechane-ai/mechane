import { readInstalledCallDiagnostics } from './installed-call-diagnostics.ts';
import { sessionWorkerDemand } from './thread-demand.ts';
import type { ManagedRequest } from './types.ts';

type DemandInput = {
  readonly sessions: ManagedRequest['sessions'];
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly agentId: string;
};

export async function readInstalledDemand({ sessions, workspaceId, sessionId, agentId }: DemandInput) {
  const calls = await readInstalledCallDiagnostics({ sessions, session: { workspaceId, sessionId, agentId } });

  return sessionWorkerDemand(calls);
}
