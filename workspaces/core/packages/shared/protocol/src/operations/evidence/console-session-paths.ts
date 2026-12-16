import {
  EvidenceArtifactId,
  ManagedAgentId,
  ManagedSessionId,
  SandboxOperationId,
  WorkspaceId,
} from '@mechane/records';
import type { InstalledActionOrigin } from '@mechane/sandbox-wire';
import { Option, Schema } from 'effect';

type Session = Pick<typeof InstalledActionOrigin.Encoded, 'workspaceId' | 'sessionId'> & {
  readonly agentId: typeof ManagedAgentId.Encoded;
};

type Artifact = Session & { readonly artifactId: typeof EvidenceArtifactId.Encoded };
type Content = Artifact & { readonly includeContent: boolean };
type Repair = Session & { readonly operationId: typeof SandboxOperationId.Encoded };

export type ConsoleSessionRoute = Session & {
  readonly resource: string;
  readonly operationId?: SandboxOperationId;
  readonly artifactId?: EvidenceArtifactId;
  readonly hasContent: boolean;
};

const PATH = {
  api: 'console-api',
  workspaces: 'workspaces',
  agents: 'agents',
  sessions: 'sessions',
  computer: 'computer',
  repairs: 'repairs',
  evidence: 'evidence',
  content: 'content',
} as const;

function sessionSegments({ workspaceId, agentId, sessionId }: Session): ReadonlyArray<string> {
  return [
    PATH.workspaces,
    encodeURIComponent(workspaceId),
    PATH.agents,
    encodeURIComponent(agentId),
    PATH.sessions,
    encodeURIComponent(sessionId),
  ];
}

export function consoleSessionComputerPath(session: Session): string {
  return ['', PATH.api, ...sessionSegments(session), PATH.computer].join('/');
}

export function consoleSessionRepairPath({ operationId, ...session }: Repair): string {
  const parts = [
    '',
    PATH.api,
    ...sessionSegments(session),
    PATH.computer,
    PATH.repairs,
    encodeURIComponent(operationId),
  ];

  return parts.join('/');
}

function evidenceResource({ ...input }: Session | Artifact | Content): string {
  const parts: Array<string> = [PATH.evidence];

  if ('artifactId' in input) {
    const artifactId = encodeURIComponent(input.artifactId);

    parts.push(artifactId);
  }

  if ('includeContent' in input && input.includeContent) {
    parts.push(PATH.content);
  }

  return parts.join('/');
}

/** Authenticated Console endpoint for a session’s evidence list, a receipt, or its captured bytes. */
export function consoleSessionEvidencePath({ ...input }: Session | Artifact | Content): string {
  return ['', PATH.api, ...sessionSegments(input), evidenceResource(input)].join('/');
}

export function matchConsoleSession({ pathname }: Pick<URL, 'pathname'>): Option.Option<ConsoleSessionRoute> {
  const [, api, , workspaceId, , agentId, , sessionId, , artifactId, content] = pathname.split('/');

  if (api !== PATH.api || !Schema.is(WorkspaceId)(workspaceId)) {
    return Option.none();
  }

  if (!Schema.is(ManagedAgentId)(agentId) || !Schema.is(ManagedSessionId)(sessionId)) {
    return Option.none();
  }

  const session = { workspaceId, agentId, sessionId };

  if (pathname === consoleSessionComputerPath(session)) {
    return Option.some({ ...session, resource: PATH.computer, hasContent: false });
  }

  if (artifactId === PATH.repairs && Schema.is(SandboxOperationId)(content)) {
    const repair = { ...session, operationId: content };

    if (pathname === consoleSessionRepairPath(repair)) {
      return Option.some({ ...repair, resource: PATH.repairs, hasContent: false });
    }
  }

  if (pathname === consoleSessionEvidencePath(session)) {
    return Option.some({ ...session, resource: PATH.evidence, hasContent: false });
  }

  if (!Schema.is(EvidenceArtifactId)(artifactId)) {
    return Option.none();
  }

  const hasContent = content === PATH.content;
  const target = { ...session, artifactId, includeContent: hasContent };

  if (pathname !== consoleSessionEvidencePath(target)) {
    return Option.none();
  }

  const resource = evidenceResource(target);

  return Option.some({ ...session, artifactId, resource, hasContent });
}

/** Human reviewer link that retains the owning workspace, agent, and session through sign-in. */
export function consoleSessionEvidenceViewerPath({ artifactId, ...session }: Artifact): string {
  const parts = ['', 'console', ...sessionSegments(session), PATH.evidence, encodeURIComponent(artifactId)];

  return parts.join('/');
}
