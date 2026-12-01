import type { ModelToolCallId } from '@mechane/records';
import { HttpHeader, HttpMethod, HttpStatusCode, MediaType } from '@mechane/records';
import type { RuntimeConfiguration } from '@mechane/runtime';
import {
  INSTALLED_TOOL_DELIVERY,
  INSTALLED_TOOL_RECOVERY,
  installedComputerServicePath,
  InstalledToolReceipt,
} from '@mechane/sandbox-wire';
import { Duration, Option, Schema } from 'effect';
import { ManagedHttpError } from './http-error.ts';
import { privateComputerHeaders } from './installed-computer.ts';

const RECEIPT_TIMEOUT = Duration.seconds(5);

type ReceiptScope = {
  readonly configuration: RuntimeConfiguration;
  readonly workspaceId: string;
  readonly sessionId: string;
  readonly environmentId: string;
  readonly workId: string;
};

type ReceiptRequest = ReceiptScope & { readonly resource: string; readonly toolId?: ModelToolCallId };
type Delivery = ReceiptScope & { readonly toolId: ModelToolCallId };

async function requestReceipt({
  configuration,
  resource,
  workId,
  toolId,
  ...session
}: ReceiptRequest): Promise<Response> {
  const path = installedComputerServicePath({ ...session, resource });
  const url = new URL(path, configuration.sandbox.origin);
  const headers = privateComputerHeaders(configuration);

  headers.set(HttpHeader.ContentType, MediaType.Json);

  const body = JSON.stringify({ workId, toolId });
  const timeoutMs = Duration.toMillis(RECEIPT_TIMEOUT);
  const signal = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, { method: HttpMethod.Post, headers, body, redirect: 'manual', signal });

  if (!response.ok) {
    await drainReceipt({ response });

    throw new ManagedHttpError(HttpStatusCode.Unavailable, 'The installed tool result receipt is unavailable');
  }

  return response;
}

export async function recoverInstalledToolResult(
  scope: ReceiptScope,
): Promise<typeof InstalledToolReceipt.Type | null> {
  const response = await requestReceipt({ ...scope, resource: INSTALLED_TOOL_RECOVERY });
  const body: unknown = await response.json();

  return Schema.decodeUnknownSync(Schema.NullOr(InstalledToolReceipt))(body);
}

export async function deliverInstalledToolResult(input: Delivery): Promise<void> {
  const response = await requestReceipt({ ...input, resource: INSTALLED_TOOL_DELIVERY });

  await drainReceipt({ response });
}

type ReceiptResponse = { readonly response: Response };

async function drainReceipt({ response }: ReceiptResponse): Promise<void> {
  const body = Option.fromNullOr(response.body);

  if (Option.isSome(body)) {
    await body.value.cancel();
  }
}
