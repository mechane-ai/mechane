import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import type { createManagedAgentRuntime, ManagedSessionSend, RuntimeConfiguration } from '@mechane/runtime';
import {
  INSTALLED_TOOL_DELIVERY,
  INSTALLED_TOOL_RECOVERY,
  installedComputerServicePath,
  InstalledToolReceipt,
  InstalledToolResult,
  installedToolResultId,
  InstalledToolResultJson,
  InstalledToolResultKind,
  MANAGED_PROVIDER_SCOPE_HEADER,
  matchesToolResult,
} from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Duration, Option, Result, Schema } from 'effect';
import { createHash } from 'node:crypto';
import { ManagedHttpError } from './http-error.ts';
import { privateComputerHeaders } from './installed-computer.ts';

const RECEIPT_TIMEOUT = Duration.seconds(5);

type ReceiptScope = {
  readonly configuration: { readonly sandbox: Pick<RuntimeConfiguration['sandbox'], 'origin' | 'bearer'> };
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly environmentId: string;
  readonly workId: string;
  readonly generation: number;
  readonly providerScope: string | null;
};

type ReceiptRequest = ReceiptScope & {
  readonly resource: string;
  readonly expectedStatus: HttpStatusCode;
  readonly body: string;
};
type Admission = ReceiptScope & { readonly send: ReturnType<typeof createManagedAgentRuntime>['send'] };
type Recovery = Admission & { readonly leaseId: string };
type Delivery = ReceiptScope & { readonly toolId: string; readonly resultDigest: string; readonly isAccepted: boolean };
type Acceptance = { readonly submitted: ManagedSessionSend['events']; readonly accepted: ManagedSessionSend['events'] };

function requireToolResultAcceptance({ submitted, accepted }: Acceptance): void {
  const matches = submitted.every((event, index) => {
    const reply = accepted[index];

    return reply !== undefined && matchesToolResult({ submitted: event, accepted: reply });
  });

  if (submitted.length !== accepted.length || !matches) {
    throw new ManagedHttpError(HttpStatusCode.BadGateway, 'The session did not confirm the submitted tool result');
  }
}

async function requestReceipt(input: ReceiptRequest): Promise<Response> {
  const { configuration, body, expectedStatus } = input;
  const path = installedComputerServicePath(input);
  const url = new URL(path, configuration.sandbox.origin);
  const headers = privateComputerHeaders(configuration);

  headers.set(HttpHeader.ContentType, MediaType.Json);

  if (input.providerScope !== null) {
    headers.set(MANAGED_PROVIDER_SCOPE_HEADER, input.providerScope);
  }

  const timeoutMs = Duration.toMillis(RECEIPT_TIMEOUT);
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, { method: HttpMethod.Post, headers, body, redirect: 'manual', signal });

  if (response.status !== expectedStatus) {
    await drainReceipt({ response });

    throw new ManagedHttpError(HttpStatusCode.Unavailable, 'The installed tool result receipt is unavailable');
  }

  return response;
}

async function recoverInstalledToolResult(scope: ReceiptScope): Promise<typeof InstalledToolReceipt.Type | null> {
  const body = JSON.stringify({ workId: scope.workId, generation: scope.generation });
  const response = await requestReceipt({
    ...scope,
    resource: INSTALLED_TOOL_RECOVERY,
    expectedStatus: HttpStatusCode.Ok,
    body,
  });
  const value: unknown = await response.json();
  const receipt = Schema.decodeUnknownSync(Schema.NullOr(InstalledToolReceipt))(value);

  if (receipt !== null && installedToolResultId(receipt) !== receipt.toolId) {
    throw new ManagedHttpError(HttpStatusCode.BadGateway, 'The saved result identifies a different tool call');
  }

  return receipt;
}

function identifyResult(value: ManagedSessionSend['events'][number]) {
  const event = Schema.decodeUnknownResult(InstalledToolResultKind)(value);

  if (Result.isFailure(event)) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'Expected a worker tool result');
  }

  const toolId = installedToolResultId({ event: event.success });
  const encoded = Result.match(Schema.decodeUnknownResult(InstalledToolResult)(value), {
    onSuccess: Schema.encodeSync(InstalledToolResultJson),
    onFailure: () => JSON.stringify(value),
  });
  const resultDigest = createHash('sha256').update(encoded).digest('hex');

  return { toolId, resultDigest };
}

async function reconcileInstalledToolResult({ isAccepted, resultDigest, toolId, ...scope }: Delivery): Promise<void> {
  const body = JSON.stringify({ workId: scope.workId, generation: scope.generation, toolId, resultDigest, isAccepted });
  const response = await requestReceipt({
    ...scope,
    resource: INSTALLED_TOOL_DELIVERY,
    expectedStatus: HttpStatusCode.NoContent,
    body,
  });

  await drainReceipt({ response });
}

export async function sendInstalledToolResults({
  batch,
  send,
  ...scope
}: Admission & { readonly batch: ManagedSessionSend }) {
  const identities = batch.events.map(identifyResult);

  for (const identity of identities) {
    await reconcileInstalledToolResult({ ...scope, ...identity, isAccepted: false });
  }

  const accepted = await send(batch);

  requireToolResultAcceptance({ submitted: batch.events, accepted });

  for (const identity of identities) {
    // Pi has committed the result. Lease recovery can finish a lost delivery acknowledgement.
    const promise = reconcileInstalledToolResult({ ...scope, ...identity, isAccepted: true });

    await capturePromise({ promise });
  }

  return accepted;
}

export async function replayInstalledToolResults({ send, leaseId, ...scope }: Recovery): Promise<void> {
  for (
    let receipt = await recoverInstalledToolResult(scope);
    receipt !== null;
    receipt = await recoverInstalledToolResult(scope)
  ) {
    const events = [receipt.event];
    const accepted = await send({ sessionId: scope.sessionId, workerLeaseId: leaseId, events });

    requireToolResultAcceptance({ submitted: events, accepted });
    await reconcileInstalledToolResult({ ...scope, ...identifyResult(receipt.event), isAccepted: true });
  }
}

type ReceiptResponse = { readonly response: Response };

async function drainReceipt({ response }: ReceiptResponse): Promise<void> {
  const body = Option.fromNullOr(response.body);

  if (Option.isSome(body)) {
    await body.value.cancel();
  }
}
