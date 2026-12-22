import {
  BROWSER_CREDENTIAL,
  call,
  OperationFailed,
  OriginUnreachable,
  RequestTimedOut,
  ResponseUnreadable,
} from '@mechane/client';
import { ConsoleStorageFailed } from '@mechane/console-cache';
import { ErrorFamily } from '@mechane/protocol';
import type { catalog, CredentialValue, OperationInput, OperationOutput } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import { Duration, Effect, Option, Redacted, Result, Schema } from 'effect';
import {
  isManagedResourceDenied,
  ManagedResourceMismatch,
  ManagedSessionUnavailable,
  managedStatus,
  managedValidationMessage,
} from './managed-errors.ts';
import { isTransientReadFailure, ReadResponseFailed, ReadTimedOut, recoverRead } from './read-recovery.ts';

type ConsoleOperation =
  | 'showPrincipal'
  | 'listWorkspaces'
  | 'putCredential'
  | 'reviewExoImports'
  | 'installExoImport'
  | 'reviewExoPairing'
  | 'approveExoPairing'
  | 'previewSharingRequest'
  | 'approveSharingRequest'
  | 'listMcpConnections'
  | 'authorizeMcpConnection'
  | 'disconnectMcpConnection'
  | 'readMcpConnection'
  | 'listSharingGrants'
  | 'revokeSharingGrant'
  | 'listReviewClientPairs'
  | 'getReviewClientPair'
  | 'approveReviewClientPair'
  | 'revokeReviewClientPair'
  | 'getExoWakeRequest'
  | 'approveExoWakeRequest'
  | 'listExoWakes'
  | 'issueExoWake'
  | 'revokeExoWake'
  | 'listPrograms'
  | 'showProgram'
  | 'getProgramAccess'
  | 'listProgramRuns'
  | 'listRoutines'
  | 'createRoutine'
  | 'pauseRoutine'
  | 'resumeRoutine'
  | 'runRoutine';

type Input<N extends ConsoleOperation> = OperationInput<(typeof catalog)[N]>;
export type Output<N extends ConsoleOperation> = OperationOutput<(typeof catalog)[N]>;

/** A cancelable browser call using the existing session cookie. */
export type ConsoleApi = <N extends ConsoleOperation>(
  name: N,
  input: Input<N>,
  signal?: AbortSignal,
) => Promise<Output<N>>;

const SCOPE_FAILURE_FAMILIES: ReadonlySet<ErrorFamily> = new Set([ErrorFamily.Unauthenticated, ErrorFamily.Forbidden]);

const READ_FAILURE_SCOPES: ReadonlyMap<string, 'scope'> = new Map([['WorkspaceNotFound', 'scope']]);

const SESSION_CHANGES: ReadonlySet<string> = new Set(['IdentityNotAdmitted', 'WorkspaceNotFound']);
const ADMISSION_READS: ReadonlySet<ConsoleOperation> = new Set(['showPrincipal', 'listWorkspaces']);
const CONSOLE_REQUEST_TIMEOUT = Duration.seconds(40);

/** One Promise boundary for the browser libraries; the shared client owns wire validation and typed failures. */
export function createApi(origin: URL, lifetime: AbortSignal, onSessionEnded: (failure?: unknown) => void): ConsoleApi {
  return async function request<N extends ConsoleOperation>(
    name: N,
    input: Input<N>,
    signal?: AbortSignal,
  ): Promise<Output<N>> {
    const combined = signal === undefined ? lifetime : AbortSignal.any([lifetime, signal]);

    async function exchange(requestSignal: AbortSignal, timeout: Duration.Duration): Promise<Output<N>> {
      const operation = call({
        maxResponseBytes: Option.none(),
        name,
        input,
        credential: BROWSER_CREDENTIAL,
        origin,
        timeout,
        userAgent: 'mechane-console',
      });

      const result = await Effect.runPromise(Effect.result(operation), { signal: requestSignal });

      if (Result.isFailure(result)) {
        const failure = result.failure;

        if (failure instanceof OperationFailed && !lifetime.aborted) {
          const hasSessionChanged =
            failure.family === ErrorFamily.Unauthenticated || SESSION_CHANGES.has(failure.failure._tag);

          if (hasSessionChanged) {
            onSessionEnded(failure);
          }
        }

        throw failure;
      }

      return result.success;
    }

    if (ADMISSION_READS.has(name)) {
      return await recoverRead({ signal: combined, read: exchange });
    }

    return await exchange(combined, CONSOLE_REQUEST_TIMEOUT);
  };
}

export function createCredentialCommand(api: ConsoleApi, workspaceId: WorkspaceId, lifetime: AbortSignal) {
  return async (secretReference: string, value: CredentialValue): Promise<void> => {
    try {
      lifetime.throwIfAborted();
      await api('putCredential', { workspaceId, secretReference, value, isCreateOnly: true });
    } finally {
      Redacted.wipeUnsafe(value);
    }
  };
}

const credentialMessages: ReadonlyMap<string, string> = new Map([
  ['CredentialAlreadyExists', 'This reference already exists. Its value is unchanged.'],
  ['WorkspaceOwnerRequired', 'Only workspace owners can create credentials.'],
]);

export function credentialProblemMessage(error: unknown): string {
  const message = error instanceof OperationFailed ? credentialMessages.get(error.failure._tag) : undefined;

  return message ?? 'Creation could not be confirmed. Check the reference before trying again.';
}

/** Only a local persistence failure can trigger automatic workspace reopening. */
export const isStorageFailure = Schema.is(ConsoleStorageFailed);

/** A safe user-facing explanation that does not expose transport details. */
export function problemMessage(error: unknown): string {
  if (
    Schema.is(ManagedResourceMismatch)(error) ||
    Schema.is(ManagedSessionUnavailable)(error) ||
    managedStatus(error) === HttpStatusCode.NotFound
  ) {
    return 'This resource is unavailable in the selected agent or session.';
  }

  if (managedStatus(error) === HttpStatusCode.Forbidden) {
    return 'Your account cannot open this resource.';
  }

  if (managedStatus(error) === HttpStatusCode.Conflict) {
    return 'The session changed. Refresh its latest state before trying again.';
  }

  const validationMessage = managedValidationMessage(error);

  if (validationMessage !== undefined) {
    return validationMessage;
  }

  if (error instanceof OriginUnreachable) {
    return 'Could not reach this mechane installation. Check the connection and try again.';
  }

  if (isTransientReadFailure(error)) {
    return 'The service is temporarily unavailable. Try again in a moment.';
  }

  if (error instanceof ReadTimedOut) {
    return 'The service did not respond in time. Try again.';
  }

  if (error instanceof ReadResponseFailed) {
    return 'The conversation could not be loaded. Try again.';
  }

  if (error instanceof OperationFailed) {
    return error.reason;
  }

  if (Schema.is(ConsoleStorageFailed)(error)) {
    return error.message;
  }

  if (error instanceof RequestTimedOut || error instanceof ResponseUnreadable) {
    return 'The server did not confirm the result. Refresh before making changes; retrying this message or creation uses the same request ID.';
  }

  if (error instanceof Error && error.name === 'AbortError') {
    return 'The request was canceled.';
  }

  return 'Could not load this data. Try again.';
}

/** Whether loading a session failed because its credential is no longer valid. */
export function isSignedOut(error: unknown): boolean {
  return error instanceof OperationFailed && error.family === ErrorFamily.Unauthenticated;
}

/** Transient failures may retain a snapshot; authorization or removal failures must hide it. */
export function canRetainResult(error: unknown): boolean {
  return readFailureScope(error) === undefined;
}

/** The smallest confirmed removal boundary; undefined leaves admitted content available. */
export function readFailureScope(error: unknown): 'scope' | 'request' | undefined {
  if (
    Schema.is(ManagedResourceMismatch)(error) ||
    Schema.is(ManagedSessionUnavailable)(error) ||
    isManagedResourceDenied(error)
  ) {
    return 'request';
  }

  if (managedStatus(error) === HttpStatusCode.Unauthorized) {
    return 'scope';
  }

  if (!(error instanceof OperationFailed)) {
    return undefined;
  }

  if (SCOPE_FAILURE_FAMILIES.has(error.family)) {
    return 'scope';
  }

  const scope = READ_FAILURE_SCOPES.get(error.failure._tag);

  if (scope !== undefined) {
    return scope;
  }

  return error.family === ErrorFamily.NotFound ? 'request' : undefined;
}
