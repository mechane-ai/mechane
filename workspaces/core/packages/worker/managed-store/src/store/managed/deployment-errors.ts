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
const DeploymentRunErrorSchema = Schema.Struct({ type: DeploymentRunErrorTypeSchema, message: StoredText });

const SELF_HOSTED_UNSUPPORTED_MARKERS: ReadonlyArray<string> = [
  'unsupported',
  'not supported',
  'unavailable',
  'disabled',
];

const SESSION_REJECTION_MARKERS: ReadonlyArray<string> = [
  'session creation rejected',
  'workspace_allowance',
  'mech_allowance',
  'session_budget',
  'mech_disabled',
];

const ORGANIZATION_DISABLED_MARKERS: ReadonlyArray<string> = ['disabled', 'suspended', 'archived'];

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

function matchesMissing(normalized: string): boolean {
  return normalized.includes('not found') || normalized.includes('unknown') || normalized.includes('missing');
}

function isMcpEgressBlocked(normalized: string): boolean {
  if (normalized.includes('mcp') && (normalized.includes('egress') || normalized.includes('blocked'))) {
    return true;
  }

  return normalized.includes('egress') && normalized.includes('blocked');
}

function isSelfHostedUnsupported(normalized: string): boolean {
  const mentionsSelfHosted = normalized.includes('self_hosted') || normalized.includes('self-hosted');

  if (!mentionsSelfHosted) {
    return false;
  }

  return SELF_HOSTED_UNSUPPORTED_MARKERS.some((marker) => normalized.includes(marker));
}

function isSessionRejectionMessage(normalized: string): boolean {
  return SESSION_REJECTION_MARKERS.some((marker) => normalized.includes(marker));
}

function classifyResourceMessage(normalized: string): DeploymentRunErrorType | null {
  if (normalized.includes('agent') && normalized.includes('archived')) {
    return 'agent_archived_error';
  }

  if (normalized.includes('environment') && normalized.includes('archived')) {
    return 'environment_archived_error';
  }

  if (normalized.includes('environment') && matchesMissing(normalized)) {
    return 'environment_not_found_error';
  }

  if (normalized.includes('vault') && normalized.includes('archived')) {
    return 'vault_archived_error';
  }

  if (normalized.includes('vault') && matchesMissing(normalized)) {
    return 'vault_not_found_error';
  }

  if (normalized.includes('memory store') && normalized.includes('archived')) {
    return 'memory_store_archived_error';
  }

  if (normalized.includes('skill') && (matchesMissing(normalized) || normalized.includes('unavailable'))) {
    return 'skill_not_found_error';
  }

  const mentionsSessionResource =
    normalized.includes('session resource') ||
    normalized.includes('session repository') ||
    normalized.includes('memory store');

  if (mentionsSessionResource && matchesMissing(normalized)) {
    return 'session_resource_not_found_error';
  }

  if (normalized.includes('file') && matchesMissing(normalized)) {
    return 'file_not_found_error';
  }

  return null;
}

function classifyByMessage(normalized: string): DeploymentRunErrorType | null {
  if (normalized.includes('rate limit') || normalized.includes('too many requests')) {
    return 'session_rate_limited_error';
  }

  const resourceError = classifyResourceMessage(normalized);

  if (resourceError !== null) {
    return resourceError;
  }

  if (normalized.includes('workspace_suspended')) {
    return 'workspace_archived_error';
  }

  if (normalized.includes('workspace') && (normalized.includes('archived') || normalized.includes('suspended'))) {
    return 'workspace_archived_error';
  }

  if (
    normalized.includes('organization') &&
    ORGANIZATION_DISABLED_MARKERS.some((marker) => normalized.includes(marker))
  ) {
    return 'organization_disabled_error';
  }

  if (isSelfHostedUnsupported(normalized)) {
    return 'self_hosted_resources_unsupported_error';
  }

  if (isMcpEgressBlocked(normalized)) {
    return 'mcp_egress_blocked_error';
  }

  if (isSessionRejectionMessage(normalized)) {
    return 'session_creation_rejected_error';
  }

  return null;
}

function classifyManagedStoreError(failure: ManagedStoreError): DeploymentRunError {
  if (failure.status === HttpStatusCode.TooManyRequests) {
    return {
      type: 'session_rate_limited_error',
      message: sanitizeMessage(failure.message, 'session_rate_limited_error'),
    };
  }

  const matched = classifyByMessage(failure.message.toLowerCase());

  if (matched !== null) {
    return { type: matched, message: sanitizeMessage(failure.message, matched) };
  }

  if (REJECTION_STATUS_CODES.has(failure.status)) {
    return {
      type: 'session_creation_rejected_error',
      message: sanitizeMessage(failure.message, 'session_creation_rejected_error'),
    };
  }

  return { type: 'unknown_error', message: sanitizeMessage(failure.message, 'unknown_error') };
}

function classifyDeploymentRunError(failure: unknown): DeploymentRunError {
  if (failure instanceof DeploymentRunFailureError) {
    return { type: failure.runErrorType, message: sanitizeMessage(failure.message, failure.runErrorType) };
  }

  if (Schema.is(DeploymentRunErrorSchema)(failure)) {
    return { type: failure.type, message: sanitizeMessage(failure.message, failure.type) };
  }

  if (failure instanceof ManagedStoreError) {
    return classifyManagedStoreError(failure);
  }

  if (Schema.is(ErrorWithStatusSchema)(failure) && failure.status === HttpStatusCode.TooManyRequests) {
    return {
      type: 'session_rate_limited_error',
      message: sanitizeMessage(failure.message ?? '', 'session_rate_limited_error'),
    };
  }

  if (failure instanceof Error) {
    const matched = classifyByMessage(failure.message.toLowerCase());

    if (matched !== null) {
      return { type: matched, message: sanitizeMessage(failure.message, matched) };
    }

    return { type: 'unknown_error', message: sanitizeMessage(failure.message, 'unknown_error') };
  }

  if (typeof failure === 'string') {
    const matched = classifyByMessage(failure.toLowerCase());

    if (matched !== null) {
      return { type: matched, message: sanitizeMessage(failure, matched) };
    }

    return { type: 'unknown_error', message: sanitizeMessage(failure, 'unknown_error') };
  }

  return { type: 'unknown_error', message: DEFAULT_ERROR_MESSAGES.unknown_error };
}

export const deploymentRunErrors = {
  classify: classifyDeploymentRunError,
  create: deploymentRunError,
  isAutoPausing: isAutoPausingRunError,
} as const;
