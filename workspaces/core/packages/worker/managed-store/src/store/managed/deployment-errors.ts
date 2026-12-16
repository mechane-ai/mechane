import { ManagedStoreError, StoredText } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';

const MESSAGE_MAX_CHARS = 1024;

const AUTO_PAUSING_RUN_ERROR_LIST = [
  'agent_archived_error',
  'environment_archived_error',
  'environment_not_found_error',
  'vault_not_found_error',
  'vault_archived_error',
  'file_not_found_error',
  'memory_store_archived_error',
  'skill_not_found_error',
  'session_resource_not_found_error',
  'workspace_archived_error',
  'organization_disabled_error',
  'self_hosted_resources_unsupported_error',
  'mcp_egress_blocked_error',
  'unknown_error',
] as const;

const NON_AUTO_PAUSING_RUN_ERROR_LIST = ['session_rate_limited_error', 'session_creation_rejected_error'] as const;

const ALL_RUN_ERROR_LIST = [...AUTO_PAUSING_RUN_ERROR_LIST, ...NON_AUTO_PAUSING_RUN_ERROR_LIST] as const;

export type AutoPausingRunErrorType = (typeof AUTO_PAUSING_RUN_ERROR_LIST)[number];
export type NonAutoPausingRunErrorType = (typeof NON_AUTO_PAUSING_RUN_ERROR_LIST)[number];
export type DeploymentRunErrorType = AutoPausingRunErrorType | NonAutoPausingRunErrorType;

export type DeploymentRunError = { readonly type: DeploymentRunErrorType; readonly message: string };

const AutoPausingRunErrorTypeSchema = Schema.Literals(AUTO_PAUSING_RUN_ERROR_LIST);
const DeploymentRunErrorTypeSchema = Schema.Literals(ALL_RUN_ERROR_LIST);
const isDeploymentRunError = Schema.is(Schema.Struct({ type: DeploymentRunErrorTypeSchema, message: StoredText }));

const ErrorWithStatusSchema = Schema.Struct({ status: Schema.Number, message: Schema.optionalKey(StoredText) });

const REJECTION_STATUS_CODES: ReadonlySet<number> = new Set([
  HttpStatusCode.BadRequest,
  HttpStatusCode.Forbidden,
  HttpStatusCode.Conflict,
  HttpStatusCode.PreconditionFailed,
]);

const DEFAULT_ERROR_MESSAGES: Readonly<Record<DeploymentRunErrorType, string>> = {
  agent_archived_error: 'Agent is archived',
  environment_archived_error: 'Environment is archived',
  environment_not_found_error: 'Environment not found',
  vault_not_found_error: 'Vault not found',
  vault_archived_error: 'Vault is archived',
  file_not_found_error: 'File not found',
  memory_store_archived_error: 'Memory store is archived',
  skill_not_found_error: 'Skill not found',
  session_resource_not_found_error: 'Session resource not found',
  workspace_archived_error: 'Workspace is archived or suspended',
  organization_disabled_error: 'Organization is disabled',
  self_hosted_resources_unsupported_error: 'Self-hosted resources are unsupported for this deployment',
  mcp_egress_blocked_error: 'MCP egress is blocked',
  session_rate_limited_error: 'Session creation is rate limited',
  session_creation_rejected_error: 'Session creation was rejected',
  unknown_error: 'Deployment run failed with an unexpected error',
};

type ResourceFailure = readonly [ManagedStoreError['status'], AutoPausingRunErrorType, string?];

const RESOURCE_FAILURES = {
  archivedAgent: [HttpStatusCode.BadRequest, 'agent_archived_error', 'Cannot start a session with an archived agent'],
  archivedSubagent: [
    HttpStatusCode.BadRequest,
    'agent_archived_error',
    'Cannot start a session with an archived subagent',
  ],
  missingEnvironment: [HttpStatusCode.NotFound, 'environment_not_found_error'],
  missingVault: [HttpStatusCode.NotFound, 'vault_not_found_error'],
  archivedVault: [HttpStatusCode.BadRequest, 'vault_archived_error', 'Cannot attach an archived vault'],
  missingFile: [HttpStatusCode.NotFound, 'file_not_found_error'],
  missingMemoryStore: [HttpStatusCode.NotFound, 'session_resource_not_found_error', 'Unknown memory store'],
  archivedMemoryStore: [HttpStatusCode.BadRequest, 'memory_store_archived_error'],
  missingSkillVersion: [
    HttpStatusCode.BadRequest,
    'skill_not_found_error',
    'Agent configuration references an unavailable skill version',
  ],
  missingSkillContent: [HttpStatusCode.Conflict, 'skill_not_found_error', 'Pinned skill content is unavailable'],
} as const satisfies Readonly<Record<string, ResourceFailure>>;

export function sessionResourceError(reason: keyof typeof RESOURCE_FAILURES): ManagedStoreError & DeploymentRunError {
  const [status, type, message = DEFAULT_ERROR_MESSAGES[type]] = RESOURCE_FAILURES[reason];

  return Object.assign(new ManagedStoreError(status, message), { type });
}

export class DeploymentRunFailureError extends Error {
  readonly runErrorType: DeploymentRunErrorType;

  constructor(type: DeploymentRunErrorType, message: string) {
    super(message);

    this.runErrorType = type;
    this.name = 'DeploymentRunFailureError';
  }
}

function deploymentRunError(type: DeploymentRunErrorType, message: string): DeploymentRunFailureError {
  return new DeploymentRunFailureError(type, message);
}

export const isAutoPausingRunError = Schema.is(AutoPausingRunErrorTypeSchema);

function sanitizeMessage(message: string, fallbackType: DeploymentRunErrorType): string {
  const trimmed = message.trim();

  if (trimmed.length === 0) {
    return DEFAULT_ERROR_MESSAGES[fallbackType];
  }

  if (trimmed.length <= MESSAGE_MAX_CHARS) {
    return trimmed;
  }

  return trimmed.slice(0, MESSAGE_MAX_CHARS);
}

function classifyDeploymentRunError(failure: unknown): DeploymentRunError {
  if (failure instanceof DeploymentRunFailureError) {
    return { type: failure.runErrorType, message: sanitizeMessage(failure.message, failure.runErrorType) };
  }

  // A resource failure carries both a run type and an HTTP status. Only the run type decides whether to pause.
  if (isDeploymentRunError(failure)) {
    return { type: failure.type, message: sanitizeMessage(failure.message, failure.type) };
  }

  if (Schema.is(ErrorWithStatusSchema)(failure) && failure.status === HttpStatusCode.TooManyRequests) {
    return {
      type: 'session_rate_limited_error',
      message: sanitizeMessage(failure.message ?? '', 'session_rate_limited_error'),
    };
  }

  if (failure instanceof ManagedStoreError && REJECTION_STATUS_CODES.has(failure.status)) {
    return {
      type: 'session_creation_rejected_error',
      message: sanitizeMessage(failure.message, 'session_creation_rejected_error'),
    };
  }

  if (failure instanceof Error) {
    return { type: 'unknown_error', message: sanitizeMessage(failure.message, 'unknown_error') };
  }

  if (typeof failure === 'string') {
    return { type: 'unknown_error', message: sanitizeMessage(failure, 'unknown_error') };
  }

  return { type: 'unknown_error', message: DEFAULT_ERROR_MESSAGES.unknown_error };
}

export const deploymentRunErrors = {
  classify: classifyDeploymentRunError,
  create: deploymentRunError,
  isAutoPausing: isAutoPausingRunError,
} as const;
