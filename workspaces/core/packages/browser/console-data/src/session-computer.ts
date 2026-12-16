import {
  ConsoleSessionComputer,
  ConsoleSessionRepairReceipt,
  InstalledCheckpointRepair,
  consoleSessionComputerPath,
  consoleSessionRepairPath,
} from '@mechane/protocol';
import { HttpStatusCode, SandboxOperationId, SHA256_PATTERN } from '@mechane/records';
import type { WorkspaceId } from '@mechane/records';
import { Duration, Option, Result, Schema } from 'effect';
import { Hex } from 'effect/encoding';
import { readFailureScope } from './api.ts';
import { managedStatus } from './managed-errors.ts';
import type { ManagedClient } from './managed-reads.ts';
import type { ReadRequest } from './requests.ts';

type ComputerRequest = ReadRequest<'sessionComputer'>;
type Repair = typeof InstalledCheckpointRepair.Type;
type Receipt = typeof ConsoleSessionRepairReceipt.Type;
type Connection = { readonly client: ManagedClient; readonly scope: string; readonly workspaceId: WorkspaceId };
type Command = Connection & {
  readonly signalForRead: (request: ComputerRequest) => AbortSignal;
  readonly refresh: (request: ComputerRequest) => Promise<void>;
  readonly onFailure: (request: ComputerRequest, error: unknown, signal: AbortSignal) => Promise<void>;
};

const requestTimeoutMs = Duration.toMillis('40 seconds');
const decodeComputer = Schema.decodeUnknownPromise(ConsoleSessionComputer, { onExcessProperty: 'error' });
const decodeReceipt = Schema.decodeUnknownPromise(ConsoleSessionRepairReceipt, { onExcessProperty: 'error' });
const encodeRepair = Schema.encodeSync(InstalledCheckpointRepair);
const pendingRepair = Schema.fromJsonString(
  Schema.Struct({ operationId: SandboxOperationId, digest: Schema.String.check(Schema.isPattern(SHA256_PATTERN)) }),
);

type Submission = typeof pendingRepair.Type;
type ProposedRepair = { readonly target: Repair; readonly digest: string; readonly retryId?: SandboxOperationId };
type RepairOutcome =
  | Receipt
  | { readonly status: 'unconfirmed'; readonly operationId: SandboxOperationId }
  | { readonly status: 'conflict' | 'unavailable' };

export type ComputerReport = {
  readonly computer: ConsoleSessionComputer;
  readonly proposal?: ProposedRepair;
  readonly receipt?: Receipt;
  readonly uncertainId?: SandboxOperationId;
  readonly isStorageUnavailable?: boolean;
};

function pendingKey(scope: string, request: ComputerRequest): string {
  return JSON.stringify(['mechane:repair', scope, request.id]);
}

function readSubmission(key: string): Submission | undefined {
  const value = sessionStorage.getItem(key);

  if (value === null) {
    return;
  }

  const submitted = Schema.decodeUnknownResult(pendingRepair)(value);

  if (Result.isFailure(submitted)) {
    throw new Error('Invalid repair identity');
  }

  return submitted.success;
}

function clearSubmission(key: string, operationId: SandboxOperationId): void {
  if (readSubmission(key)?.operationId === operationId) {
    sessionStorage.removeItem(key);
  }
}

async function proposalFor(target: Repair | undefined): Promise<ProposedRepair | undefined> {
  if (target === undefined) {
    return;
  }

  // Keep only the retry identity in this tab. The owner must return the same target again before resubmission.
  const bytes = new TextEncoder().encode(JSON.stringify(encodeRepair(target)));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

  return { target, digest: Hex.encode(digest) };
}

async function receiptFor(wire: unknown, operationId: SandboxOperationId): Promise<Receipt> {
  const receipt = await decodeReceipt(wire);

  if (receipt.operationId !== operationId) {
    throw new Error('Unexpected repair receipt');
  }

  return receipt;
}

async function followRepair(
  { client, workspaceId }: Connection,
  request: ComputerRequest,
  operationId: SandboxOperationId,
  signal: AbortSignal,
): Promise<Receipt | 'missing' | 'unavailable'> {
  const path = consoleSessionRepairPath({ workspaceId, ...request, operationId });

  try {
    const wire = await client.get<unknown>(new URL(path, client.baseURL).href, { signal, timeout: requestTimeoutMs });

    return await receiptFor(wire, operationId);
  } catch (error) {
    if (managedStatus(error) === HttpStatusCode.NotFound) {
      return 'missing';
    }

    if (readFailureScope(error) !== undefined) {
      throw error;
    }

    // Keep the passive observations visible. An interrupted lookup cannot authorize a retry.
    return 'unavailable';
  }
}

async function inspectComputer(
  computer: ConsoleSessionComputer,
  connection: Connection,
  request: ComputerRequest,
  signal: AbortSignal,
): Promise<ComputerReport> {
  if (Option.isNone(computer.diagnostics)) {
    return { computer };
  }

  const key = pendingKey(connection.scope, request);
  const stored = Result.try(() => readSubmission(key));
  const { inspection } = computer.diagnostics.value;
  const latest = Option.getOrUndefined(Option.flatMap(inspection, (value) => value.latestRepair));
  const receipt = latest === undefined ? {} : { receipt: latest };

  if (Result.isFailure(stored)) {
    return { computer, ...receipt, isStorageUnavailable: true };
  }

  const target = Option.getOrUndefined(Option.flatMap(inspection, (value) => value.repair));
  const proposal = await proposalFor(target);
  const submission = stored.success;
  const eligible = proposal !== undefined && latest?.status !== 'pending' ? { proposal } : {};

  if (submission === undefined) {
    return { computer, ...receipt, ...eligible };
  }

  const { operationId, digest } = submission;
  const result =
    latest?.operationId === operationId ? latest : await followRepair(connection, request, operationId, signal);

  signal.throwIfAborted();

  if (result === 'missing' || result === 'unavailable') {
    const retry =
      result === 'missing' && eligible.proposal?.digest === digest
        ? { proposal: { ...eligible.proposal, retryId: operationId } }
        : {};

    return { computer, uncertainId: operationId, ...retry };
  }

  if (result.status !== 'pending') {
    clearSubmission(key, operationId);
  }

  return { computer, receipt: result, ...(result.status === 'failed' ? eligible : {}) };
}

export async function loadSessionComputer(connection: Connection, request: ComputerRequest, signal: AbortSignal) {
  try {
    const { client, workspaceId } = connection;
    const path = consoleSessionComputerPath({ workspaceId, ...request });
    const wire = await client.get<unknown>(new URL(path, client.baseURL).href, { signal, timeout: requestTimeoutMs });

    const computer = await decodeComputer(wire);

    return await inspectComputer(computer, connection, request, signal);
  } catch (error) {
    const status = managedStatus(error);

    if (status === HttpStatusCode.BadRequest || status === HttpStatusCode.UnprocessableEntity) {
      throw new Error('Computer inspection failed', { cause: error });
    }

    throw error;
  }
}

function rememberRepair(key: string, proposal: ProposedRepair): SandboxOperationId {
  const { retryId, digest } = proposal;
  const previous = readSubmission(key);

  if (previous?.operationId !== retryId || (previous !== undefined && previous.digest !== digest)) {
    throw new Error('The repair changed. Check its receipt before trying again.');
  }

  const operationId = retryId ?? SandboxOperationId.make(crypto.randomUUID());

  sessionStorage.setItem(key, JSON.stringify({ operationId, digest }));

  return operationId;
}

export function createComputerRepair({ client, workspaceId, scope, refresh, signalForRead, onFailure }: Command) {
  return async function submit(request: ComputerRequest, proposal: ProposedRepair): Promise<RepairOutcome> {
    const signal = signalForRead(request);
    signal.throwIfAborted();

    const key = pendingKey(scope, request);
    const stored = Result.try(() => rememberRepair(key, proposal));

    if (Result.isFailure(stored)) {
      return { status: 'unavailable' };
    }

    const operationId = stored.success;
    const path = consoleSessionRepairPath({ workspaceId, ...request, operationId });
    const body = encodeRepair(proposal.target);

    try {
      const wire = await client.post<unknown>(new URL(path, client.baseURL).href, {
        body,
        signal,
        timeout: requestTimeoutMs,
      });

      return await receiptFor(wire, operationId);
    } catch (error) {
      if (managedStatus(error) === HttpStatusCode.Conflict) {
        clearSubmission(key, operationId);

        return { status: 'conflict' };
      }

      await onFailure(request, error, signal);

      return { status: 'unconfirmed', operationId };
    } finally {
      await Promise.allSettled([refresh(request)]);
    }
  };
}
