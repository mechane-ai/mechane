import { InstalledCallDiagnostic } from '@mechane/protocol';
import { createManagedAgentRuntime } from '@mechane/runtime';
import { Schema } from 'effect';
import type { ManagedRequest } from './types.ts';

type Session = { readonly workspaceId: string; readonly agentId: string; readonly sessionId: string };

type Saved = { readonly toolUseIds: ReadonlyArray<string>; readonly hasMore: boolean };

const diagnostic = Schema.decodeUnknownSync(InstalledCallDiagnostic.to, { onExcessProperty: 'error' });

type Read = Pick<ManagedRequest, 'sessions'> & {
  readonly session: Session;
  readonly leaseId?: string | null;
  readonly saved?: Saved | undefined;
};

export async function readInstalledCallDiagnostics({
  sessions,
  session,
  leaseId = null,
  saved,
}: Read): Promise<ReadonlyArray<InstalledCallDiagnostic>> {
  const { workspaceId, agentId, sessionId } = session;
  const runtime = createManagedAgentRuntime(sessions, { workspaceId, agentId });
  const calls = await runtime.callDiagnostics({ sessionId, leaseId });

  return calls.map(({ toolUseId, ...call }): InstalledCallDiagnostic => {
    if (toolUseId === null || call.kind !== 'worker' || call.stage !== 'result' || call.outcome === 'recorded') {
      return diagnostic(call);
    }

    if (saved?.toolUseIds.includes(toolUseId) === true) {
      return diagnostic({ ...call, outcome: 'saved', needsComputer: false });
    }

    if (leaseId !== null && saved?.hasMore !== false) {
      return diagnostic({ ...call, outcome: 'unknown', needsComputer: null });
    }

    return diagnostic(call);
  });
}
