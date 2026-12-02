import type { createConsoleManagedClient } from '@mechane/client/managed';
import { Bytes } from '@mechane/records';
import { Schema } from 'effect';

type Client = ReturnType<typeof createConsoleManagedClient>;
type SessionApi = Client['beta']['sessions'];
type Agent = Awaited<ReturnType<Client['beta']['agents']['retrieve']>>;
type DeploymentWire = Awaited<ReturnType<Client['beta']['deployments']['retrieve']>>;
type DeploymentRunWire = Awaited<ReturnType<Client['beta']['deploymentRuns']['retrieve']>>;
type ManagedFileWire = Awaited<ReturnType<Client['beta']['files']['retrieveMetadata']>>;
type Session = Awaited<ReturnType<SessionApi['retrieve']>>;
type Thread = Awaited<ReturnType<SessionApi['threads']['retrieve']>>;
type SessionEvent = Awaited<ReturnType<SessionApi['events']['list']>>['data'][number];

// Managed Agents defines its resource IDs as opaque, non-empty strings.
export const ManagedId = Schema.NonEmptyString;
export type ManagedId = typeof ManagedId.Type;

const nullableText = Schema.NullOr(Schema.String);

const SessionStatus = {
  Running: 'running',
  Idle: 'idle',
  Rescheduling: 'rescheduling',
  Terminated: 'terminated',
} as const;

const MessageType = { User: 'user.message', Agent: 'agent.message', System: 'system.message' } as const;
const isPublicMessage = Schema.is(Schema.Struct({ type: Schema.Enum(MessageType) }));
const Permission = { Ask: 'ask', Allow: 'allow', Deny: 'deny' } as const;
const DeploymentStatus = { Active: 'active', Paused: 'paused' } as const;
const DeploymentPausedReasonType = { Manual: 'manual', Error: 'error' } as const;
const DeploymentRunTriggerType = { Schedule: 'schedule', Manual: 'manual' } as const;
const status = Schema.Enum(SessionStatus);
const TOOL_DESCRIPTION_MAX_CHARS = 512;

export const ManagedAgent = Schema.Struct({
  id: ManagedId,
  archivedAt: Schema.optionalKey(nullableText),
  name: Schema.String,
  description: nullableText,
  model: Schema.String,
  version: Schema.Int,
  updatedAt: Schema.String,
});

export type ManagedAgent = typeof ManagedAgent.Type;

const ManagedDeploymentSchedule = Schema.Struct({
  expression: Schema.String,
  timezone: Schema.String,
  lastRunAt: nullableText,
  upcomingRunsAt: Schema.Array(Schema.String),
});

type ManagedDeploymentSchedule = typeof ManagedDeploymentSchedule.Type;

const ManagedDeploymentPausedReason = Schema.Union([
  Schema.Struct({ type: Schema.Literal(DeploymentPausedReasonType.Manual) }),
  Schema.Struct({ type: Schema.Literal(DeploymentPausedReasonType.Error), errorType: Schema.String }),
]);

type ManagedDeploymentPausedReason = typeof ManagedDeploymentPausedReason.Type;

export const ManagedDeployment = Schema.Struct({
  id: ManagedId,
  name: Schema.String,
  description: nullableText,
  agentId: ManagedId,
  agentVersion: Schema.Int,
  environmentId: ManagedId,
  status: Schema.Enum(DeploymentStatus),
  pausedReason: Schema.NullOr(ManagedDeploymentPausedReason),
  schedule: Schema.NullOr(ManagedDeploymentSchedule),
  budgetCents: nullableText,
  initialPrompt: nullableText,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  archivedAt: nullableText,
});

export type ManagedDeployment = typeof ManagedDeployment.Type;

export const ManagedDeploymentRun = Schema.Struct({
  id: ManagedId,
  deploymentId: ManagedId,
  agentId: ManagedId,
  agentVersion: Schema.Int,
  triggerType: Schema.Enum(DeploymentRunTriggerType),
  scheduledAt: nullableText,
  sessionId: Schema.NullOr(ManagedId),
  errorType: nullableText,
  errorMessage: nullableText,
  createdAt: Schema.String,
});

export type ManagedDeploymentRun = typeof ManagedDeploymentRun.Type;

export const ManagedEnvironment = Schema.Struct({ id: ManagedId, name: Schema.String, updatedAt: Schema.String });
export type ManagedEnvironment = typeof ManagedEnvironment.Type;

export const ManagedFile = Schema.Struct({
  id: ManagedId,
  filename: Schema.String,
  mimeType: Schema.String,
  sizeBytes: Bytes,
  createdAt: Schema.String,
  isDownloadable: Schema.Boolean,
  expiresAt: nullableText,
  scopeId: Schema.NullOr(ManagedId),
});

export type ManagedFile = typeof ManagedFile.Type;

export const ManagedSession = Schema.Struct({
  id: ManagedId,
  archivedAt: Schema.optionalKey(nullableText),
  agentId: ManagedId,
  agentName: Schema.String,
  environmentId: ManagedId,
  title: nullableText,
  status,
  updatedAt: Schema.String,
});

export type ManagedSession = typeof ManagedSession.Type;

export const ManagedThread = Schema.Struct({
  id: ManagedId,
  sessionId: ManagedId,
  name: Schema.String,
  parentThreadId: Schema.NullOr(ManagedId),
  status,
  updatedAt: Schema.String,
});

export type ManagedThread = typeof ManagedThread.Type;

export const ManagedEvent = Schema.Struct({
  id: ManagedId,
  type: Schema.String,
  text: Schema.String,
  processedAt: nullableText,
  threadId: Schema.NullOr(ManagedId),
  toolName: nullableText,
  stopReason: nullableText,
  pendingEventIds: Schema.Array(ManagedId),
  relatedEventId: Schema.NullOr(ManagedId),
  permission: Schema.NullOr(Schema.Enum(Permission)),
});

export type ManagedEvent = typeof ManagedEvent.Type;

export function projectAgent(agent: Agent): ManagedAgent {
  return {
    id: agent.id,
    archivedAt: agent.archived_at,
    name: agent.name,
    description: agent.description,
    model: agent.model.id,
    version: agent.version,
    updatedAt: agent.updated_at,
  };
}

function deploymentInitialPrompt(events: DeploymentWire['initial_events']): string | null {
  const firstUserMessage = events.find((event) => event.type === 'user.message');

  if (firstUserMessage === undefined) {
    return null;
  }

  const textBlocks = firstUserMessage.content.flatMap((block) => (block.type === 'text' ? [block.text] : []));

  return textBlocks.length === 0 ? null : textBlocks.join('\n');
}

export function projectDeployment(deployment: DeploymentWire): ManagedDeployment {
  const pausedReason: ManagedDeploymentPausedReason | null =
    deployment.paused_reason === null
      ? null
      : deployment.paused_reason.type === 'manual'
        ? { type: 'manual' }
        : { type: 'error', errorType: deployment.paused_reason.error.type };

  const schedule: ManagedDeploymentSchedule | null =
    deployment.schedule === null
      ? null
      : {
          expression: deployment.schedule.expression,
          timezone: deployment.schedule.timezone,
          lastRunAt: deployment.schedule.last_run_at ?? null,
          upcomingRunsAt: deployment.schedule.upcoming_runs_at ?? [],
        };

  return {
    id: deployment.id,
    name: deployment.name,
    description: deployment.description,
    agentId: deployment.agent.id,
    agentVersion: deployment.agent.version,
    environmentId: deployment.environment_id,
    status: deployment.status,
    pausedReason,
    schedule,
    budgetCents: deployment.budget?.max_list_cost.amount ?? null,
    initialPrompt: deploymentInitialPrompt(deployment.initial_events),
    createdAt: deployment.created_at,
    updatedAt: deployment.updated_at,
    archivedAt: deployment.archived_at,
  };
}

export function projectDeploymentRun(run: DeploymentRunWire): ManagedDeploymentRun {
  return {
    id: run.id,
    deploymentId: run.deployment_id,
    agentId: run.agent.id,
    agentVersion: run.agent.version,
    triggerType: run.trigger_context.type,
    scheduledAt: run.trigger_context.type === 'schedule' ? run.trigger_context.scheduled_at : null,
    sessionId: run.session_id,
    errorType: run.error?.type ?? null,
    errorMessage: run.error?.message ?? null,
    createdAt: run.created_at,
  };
}

export function projectFile(file: ManagedFileWire): ManagedFile {
  return {
    id: file.id,
    filename: file.filename,
    mimeType: file.mime_type,
    sizeBytes: Bytes.make(file.size_bytes),
    createdAt: file.created_at,
    isDownloadable: file.downloadable ?? true,
    expiresAt: file.expires_at ?? null,
    scopeId: file.scope?.id ?? null,
  };
}

export function projectSession(session: Session): ManagedSession {
  return {
    id: session.id,
    archivedAt: session.archived_at,
    agentId: session.agent.id,
    agentName: session.agent.name,
    environmentId: session.environment_id,
    title: session.title,
    status: session.status,
    updatedAt: session.updated_at,
  };
}

export function projectThread(thread: Thread): ManagedThread {
  return {
    id: thread.id,
    sessionId: thread.session_id,
    name: thread.agent.type === 'advisor' ? thread.agent.model : thread.agent.name,
    parentThreadId: thread.parent_thread_id,
    status: thread.status,
    updatedAt: thread.updated_at,
  };
}

function eventText(event: SessionEvent): string {
  if (event.type === 'session.error') {
    return event.error.message;
  }

  if (event.type === 'agent.tool_use' && event.name === 'bash' && typeof event.input['description'] === 'string') {
    return event.input['description'].slice(0, TOOL_DESCRIPTION_MAX_CHARS);
  }

  if (event.type === 'user.tool_confirmation') {
    return event.result;
  }

  if (isPublicMessage(event)) {
    return event.content
      .flatMap((block: { readonly type: string; readonly text?: string }) =>
        block.type === 'text' && typeof block.text === 'string' ? [block.text] : [],
      )
      .join('\n');
  }

  return '';
}

export function projectEvent(event: SessionEvent): ManagedEvent {
  const stop = 'stop_reason' in event ? event.stop_reason : null;

  const useId =
    'tool_use_id' in event
      ? event.tool_use_id
      : 'custom_tool_use_id' in event
        ? event.custom_tool_use_id
        : 'mcp_tool_use_id' in event
          ? event.mcp_tool_use_id
          : null;

  return {
    id: event.id,
    type: event.type,
    processedAt: event.processed_at ?? null,
    text: eventText(event),
    threadId: 'session_thread_id' in event ? (event.session_thread_id ?? null) : null,
    toolName:
      event.type === 'agent.mcp_tool_use'
        ? `${event.mcp_server_name} · ${event.name}`
        : 'name' in event
          ? event.name
          : null,
    stopReason: stop?.type ?? null,
    pendingEventIds: stop?.type === 'requires_action' ? stop.event_ids : [],
    relatedEventId: useId,
    permission: 'evaluated_permission' in event ? (event.evaluated_permission ?? null) : null,
  };
}
