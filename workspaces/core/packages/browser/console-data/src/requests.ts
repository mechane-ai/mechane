import { ProgramName, ProgramRevisionId } from '@mechane/protocol';
import { EvidenceArtifactId, ManagedAgentId, ManagedSessionId, RoutineId } from '@mechane/records';
import { Duration, Result, Schema } from 'effect';
import { listQuery, listQueryFields } from './list-query.ts';
import type { ListQuery } from './list-query.ts';
import { ManagedId } from './managed-records.ts';
import { restoreRecord } from './records.ts';

export const REFRESH_MS = Duration.toMillis('15 seconds');
const ACTIVITY_REFRESH_MS = Duration.toMillis('5 seconds');

const READ_KIND = {
  Agents: 'agents',
  Agent: 'agent',
  Attention: 'attention',
  Deployments: 'deployments',
  DeploymentRuns: 'deploymentRuns',
  ManagedEnvironments: 'managedEnvironments',
  ManagedFiles: 'managedFiles',
  Sessions: 'sessions',
  Session: 'session',
  SessionComputer: 'sessionComputer',
  Threads: 'threads',
  SessionEvents: 'sessionEvents',
  SessionEvidence: 'sessionEvidence',
  SessionArtifact: 'sessionArtifact',
  Programs: 'programs',
  Program: 'program',
  ProgramAccess: 'programAccess',
  ProgramRuns: 'programRuns',
  Routines: 'routines',
  SharingPreview: 'sharingPreview',
  ExoImports: 'exoImports',
  ExoPairing: 'exoPairing',
  McpConnections: 'mcpConnections',
  SharingGrants: 'sharingGrants',
  ExoWakeRequest: 'exoWakeRequest',
} as const;

/** Stable identity for one declared endpoint and cursor. */
export const ReadId = Schema.String.pipe(Schema.brand('ConsoleReadId'));
type ReadId = typeof ReadId.Type;

const PageCursor = Schema.NullOr(Schema.String);

const sessionFields = { agentId: ManagedId, sessionId: ManagedId } as const;
const programFields = { agentId: ManagedId, name: ProgramName } as const;

const ReadTarget = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.ExoWakeRequest),
    agentId: ManagedAgentId,
    requestId: RoutineId,
    sessionId: ManagedSessionId,
  }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.SharingPreview), requestId: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.ExoImports), requestId: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.ExoPairing), requestId: Schema.NonEmptyString }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.McpConnections) }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.SharingGrants) }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Agents), ...listQueryFields('agents'), page: PageCursor }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Agent), agentId: ManagedId }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Attention), agentId: ManagedId }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.Deployments),
    agentId: Schema.optionalKey(ManagedId),
    includeArchived: Schema.optionalKey(Schema.Boolean),
    page: PageCursor,
  }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.DeploymentRuns), deploymentId: ManagedId, page: PageCursor }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Programs), agentId: ManagedId }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.Program),
    ...programFields,
    revision: Schema.optionalKey(ProgramRevisionId),
  }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.ProgramAccess), ...programFields }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.ProgramRuns), ...programFields }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Routines), agentId: ManagedId, page: PageCursor }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.ManagedEnvironments), page: PageCursor }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.ManagedFiles),
    page: PageCursor,
    scopeId: Schema.optionalKey(ManagedId),
  }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.Sessions),
    ...listQueryFields('sessions'),
    agentId: ManagedId,
    page: PageCursor,
  }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Session), ...sessionFields }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.SessionComputer), ...sessionFields }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.Threads), ...sessionFields, page: PageCursor }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.SessionEvents),
    ...sessionFields,
    threadId: Schema.NullOr(ManagedId),
    page: PageCursor,
    through: PageCursor,
    isStatusOnly: Schema.Boolean,
  }),
  Schema.Struct({
    kind: Schema.Literal(READ_KIND.SessionEvidence),
    ...listQueryFields('sessionEvidence'),
    ...sessionFields,
    after: Schema.NullOr(EvidenceArtifactId),
  }),
  Schema.Struct({ kind: Schema.Literal(READ_KIND.SessionArtifact), ...sessionFields, artifactId: EvidenceArtifactId }),
]);

type ReadTarget = typeof ReadTarget.Type;
const EncodedReadTarget = Schema.fromJsonString(ReadTarget);

const ReadKind = Schema.Enum(READ_KIND);
/** The fixed API reads supported by the console's exact receipt source. */
export type ReadKind = typeof ReadKind.Type;
export type ProgramReadKind = 'programs' | 'program' | 'programAccess' | 'programRuns';

/** A declared endpoint and cursor whose serialized identity names one exact demand. */
export type ReadRequest<Kind extends ReadKind = ReadKind> = Extract<ReadTarget, { readonly kind: Kind }> & {
  readonly id: ReadId;
};

const TabRead = Schema.Struct({
  kind: Schema.Literals([
    READ_KIND.Programs,
    READ_KIND.Program,
    READ_KIND.ProgramAccess,
    READ_KIND.ProgramRuns,
    READ_KIND.Attention,
    READ_KIND.SessionComputer,
    READ_KIND.ExoImports,
    READ_KIND.ExoPairing,
    READ_KIND.SessionEvents,
    READ_KIND.SharingPreview,
    READ_KIND.McpConnections,
    READ_KIND.SharingGrants,
    READ_KIND.ExoWakeRequest,
  ]),
});

export type TabReadKind = typeof TabRead.Type.kind;
export const isTabRead = Schema.is(TabRead);

export function readInterval(target: ReadRequest): number | false {
  switch (target.kind) {
    case 'agents':
    case 'managedEnvironments':
    case 'exoImports':
    case 'exoPairing':
      return false;
    case 'sessionComputer':
    case 'exoWakeRequest':
    case 'sharingPreview':
    case 'mcpConnections':
    case 'sharingGrants':
    case 'agent':
    case 'deployments':
    case 'deploymentRuns':
    case 'programs':
    case 'program':
    case 'programAccess':
    case 'programRuns':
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
      return target.page === null && target.through === null ? ACTIVITY_REFRESH_MS : false;
  }
}

export const isManagedDetail = Schema.is(
  Schema.Struct({ kind: Schema.Literals([READ_KIND.Agent, READ_KIND.Session]) }),
);

export const isSessionEvidenceRead = Schema.is(
  Schema.Struct({ kind: Schema.Literals([READ_KIND.SessionEvidence, READ_KIND.SessionArtifact]) }),
);

/** Ordered membership for one successful API read, including successful empty results. */
export const ReadReceipt = Schema.Struct({
  id: Schema.toEncoded(ReadId),
  kind: ReadKind,
  keys: Schema.Array(Schema.String),
  nextPage: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** Null means the endpoint does not expose pagination metadata. */
  hasMore: Schema.NullOr(Schema.Boolean),
}).check(
  Schema.makeFilter(
    (receipt) => {
      const target = Schema.decodeUnknownResult(EncodedReadTarget)(receipt.id);

      return Result.isSuccess(target) && target.success.kind === receipt.kind;
    },
    { expected: 'a receipt matching its declared read' },
  ),
);

export type ReadReceipt = typeof ReadReceipt.Type;

function request<Target extends ReadTarget>(target: Target): Target & { readonly id: ReadId } {
  return { ...target, id: ReadId.make(JSON.stringify(target)) };
}

type ExoRequestInput = Pick<ReadRequest<'exoImports' | 'exoPairing'>, 'requestId'>;
type ExoWakeRequestTarget = Pick<ReadRequest<'exoWakeRequest'>, 'agentId' | 'sessionId' | 'requestId'>;

type SessionEventsInput = Pick<ReadRequest<'sessionEvents'>, 'agentId' | 'sessionId' | 'threadId' | 'page' | 'through'>;
type ProgramTarget = Pick<ReadRequest<'programRuns'>, 'agentId' | 'name'>;
type ProgramSelection = ProgramTarget & { readonly revision: ProgramRevisionId | undefined };

/** Builds stable read identities before runtime creation or during route navigation. */
export const readRequests = {
  exoWakeRequest: (target: ExoWakeRequestTarget) => request({ kind: READ_KIND.ExoWakeRequest, ...target }),
  sharingPreview: (requestId: string) => request({ kind: READ_KIND.SharingPreview, requestId }),
  exoImports: ({ requestId }: ExoRequestInput) => request({ kind: READ_KIND.ExoImports, requestId }),
  exoPairing: ({ requestId }: ExoRequestInput) => request({ kind: READ_KIND.ExoPairing, requestId }),
  mcpConnections: () => request({ kind: READ_KIND.McpConnections }),
  sharingGrants: () => request({ kind: READ_KIND.SharingGrants }),
  attention: (agentId: string) => request({ kind: READ_KIND.Attention, agentId }),
  agents: (page: string | null = null, query?: ListQuery) =>
    request({ kind: READ_KIND.Agents, page, ...listQuery('agents', query) }),
  agent: (agentId: string) => request({ kind: READ_KIND.Agent, agentId }),
  deployments: (options?: {
    readonly agentId?: ManagedId;
    readonly includeArchived?: boolean;
    readonly page?: string | null;
  }) =>
    request({
      kind: READ_KIND.Deployments,
      ...(options?.agentId === undefined ? {} : { agentId: options.agentId }),
      ...(options?.includeArchived === true ? { includeArchived: true } : {}),
      page: options?.page ?? null,
    }),
  deploymentRuns: (deploymentId: string, page: string | null = null) =>
    request({ kind: READ_KIND.DeploymentRuns, deploymentId, page }),
  programs: ({ agentId }: Pick<ProgramTarget, 'agentId'>) => request({ kind: READ_KIND.Programs, agentId }),
  program: ({ agentId, name, revision }: ProgramSelection) =>
    request({ kind: READ_KIND.Program, agentId, name, ...(revision === undefined ? {} : { revision }) }),
  programRuns: ({ agentId, name }: ProgramTarget) => request({ kind: READ_KIND.ProgramRuns, agentId, name }),
  programAccess: ({ agentId, name }: ProgramTarget) => request({ kind: READ_KIND.ProgramAccess, agentId, name }),
  routines: (agentId: string, page: string | null = null) => request({ kind: READ_KIND.Routines, agentId, page }),
  managedEnvironments: (page: string | null = null) => request({ kind: READ_KIND.ManagedEnvironments, page }),
  managedFiles: (page: string | null = null, scopeId?: ManagedId) =>
    request({ kind: READ_KIND.ManagedFiles, page, ...(scopeId === undefined ? {} : { scopeId }) }),
  sessions: (agentId: string, page: string | null = null, query?: ListQuery) =>
    request({ kind: READ_KIND.Sessions, agentId, page, ...listQuery('sessions', query) }),
  session: (agentId: string, sessionId: string) => request({ kind: READ_KIND.Session, agentId, sessionId }),
  sessionComputer: (agentId: string, sessionId: string) =>
    request({ kind: READ_KIND.SessionComputer, agentId, sessionId }),
  threads: (agentId: string, sessionId: string, page: string | null = null) =>
    request({ kind: READ_KIND.Threads, agentId, sessionId, page }),
  sessionEvents: ({ agentId, sessionId, threadId, page, through }: SessionEventsInput) =>
    request({ kind: READ_KIND.SessionEvents, agentId, sessionId, threadId, page, through, isStatusOnly: false }),
  sessionEvidence: (
    { agentId, sessionId }: { readonly agentId: ManagedId; readonly sessionId: ManagedId },
    after: string | null = null,
    query?: ListQuery,
  ) =>
    request({
      kind: READ_KIND.SessionEvidence,
      ...listQuery('sessionEvidence', query),
      agentId,
      sessionId,
      after: after === null ? null : EvidenceArtifactId.make(after),
    }),
  sessionArtifact: (agentId: string, sessionId: string, artifactId: string) =>
    request({ kind: READ_KIND.SessionArtifact, agentId, sessionId, artifactId: EvidenceArtifactId.make(artifactId) }),
  sessionStatus: (agentId: string, sessionId: string) =>
    request({
      kind: READ_KIND.SessionEvents,
      agentId,
      sessionId,
      threadId: null,
      page: null,
      through: null,
      isStatusOnly: true,
    }),
} as const;

/** Rejects stored identities that do not name one of the declared endpoint demands. */
export function decodeReadRequest(id: string): ReadRequest {
  const target = restoreRecord(EncodedReadTarget, id);

  return { ...target, id: ReadId.make(id) };
}
