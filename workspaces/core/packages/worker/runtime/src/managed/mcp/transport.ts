import { createMCPClient } from '@ai-sdk/mcp';
import type { ListToolsResult, MCPClient } from '@ai-sdk/mcp';
import { HttpHeader, HttpMethod, HttpStatusCode } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { MCP_MAX_LIST_PAGES, MCP_MAX_TOOLS, TOOL_REQUEST_TIMEOUT_MS } from '../../tools/constants.ts';
import { boundedToolFetch } from '../../tools/http.ts';
import { verifyManagedHost } from '../egress.ts';
import type { ManagedWireObject } from '../protocol.ts';
import { issueManagedMcpIdentity, validateManagedMcpIdentity } from './identity.ts';
import { managedMcpUrl, MCP_RESPONSE_BUFFER_BYTES, mcpResourceUrl } from './settings.ts';
import type { ManagedMcpSettings } from './settings.ts';
import type { ManagedMcpContext, McpDispatchAuthority } from './types.ts';

export class ManagedMcpAuthenticationError extends Error {
  override readonly name = 'ManagedMcpAuthenticationError';
}

type Connection = {
  readonly client: MCPClient;
  readonly secrets: ReadonlySet<string>;
  readonly isAuthenticationFailed: boolean;
  readonly isResponseTruncated: boolean;
};

const isToolCall = Schema.is(Schema.Struct({ method: Schema.Literal('tools/call') }));

const rejectedPostResponses: ReadonlySet<number> = new Set([
  HttpStatusCode.NotFound,
  HttpStatusCode.MethodNotAllowed,
  HttpStatusCode.NotAcceptable,
  HttpStatusCode.UnsupportedMediaType,
]);

const authorizationFailures: ReadonlySet<number> = new Set([HttpStatusCode.Unauthorized, HttpStatusCode.Forbidden]);

function isSseDestination(url: URL, declared: URL): boolean {
  if (url.origin !== declared.origin || !url.pathname.startsWith(new URL('.', declared).pathname)) {
    return false;
  }

  const credentialsOrFragment = [url.username, url.password, url.hash].some((value) => value.length > 0);

  return !credentialsOrFragment && !/%2f|%5c/iu.test(url.pathname);
}

function requestUrl(input: RequestInfo | URL): URL {
  if (input instanceof Request) {
    return new URL(input.url);
  }

  return new URL(input);
}

export async function connectManagedMcp(
  context: ManagedMcpContext,
  server: ManagedWireObject,
  beforeDispatch?: Transport['beforeDispatch'],
): Promise<Connection> {
  const name = server['name'];
  const target = server['url'];

  if (typeof name !== 'string' || typeof target !== 'string') {
    throw new TypeError('Invalid session MCP server');
  }

  const url = managedMcpUrl(target, context.settings);

  const grant = {
    workspaceId: context.workspaceId,
    sessionId: context.sessionId,
    agentId: context.agentId,
    serverName: name,
    serverUrl: target,
  };

  let hasCredential = false;

  return await connectMcp({
    url,
    settings: context.settings,
    signal: context.signal,
    beforeDispatch,
    async authorize({ isCall, destination }) {
      const requested: typeof grant & { threadId?: string } = { ...grant };

      if (isCall) {
        requested.threadId = context.threadId;
      }

      const { token, actor, server: admitted, isSealedExoRun } = await context.authorize(requested);

      const isDeclared = admitted['name'] === name && admitted['url'] === target;
      const isRevoked = hasCredential && token === null;

      if (!isDeclared || isRevoked) {
        throw new Error('MCP credential is no longer available');
      }

      hasCredential ||= token !== null;

      if (destination.href !== url.href) {
        const receiver = new URL(destination);
        receiver.search = '';

        validateManagedMcpIdentity({
          configuration: context.settings.agentIdentity,
          server: { ...admitted, url: receiver.href },
        });
      }

      const identity = await issueManagedMcpIdentity({
        configuration: context.settings.agentIdentity,
        server: admitted,
        agentId: context.agentId,
        actor: actor ?? undefined,
      });

      return { token, identity, isSealedExoRun };
    },
  });
}

export type PersonalMcpTarget = {
  readonly serverUrl: string;
  readonly authorize: () => Promise<Redacted.Redacted>;
  readonly signal: AbortSignal;
};

export async function connectPersonalMcp({ serverUrl, authorize, signal }: PersonalMcpTarget): Promise<Connection> {
  const url = mcpResourceUrl(serverUrl);
  let hasDispatched = false;

  return await connectMcp({
    url,
    settings: { allowedHostnames: new Set([url.hostname]), privateHostnames: new Set<string>() },
    signal,
    async authorize() {
      const token = await authorize();

      if (Redacted.value(token).trim().length === 0) {
        throw new Error('Missing MCP authorization');
      }

      return { token, identity: null, isSealedExoRun: false };
    },
    async beforeDispatch() {
      if (hasDispatched) {
        throw new Error('Repeated MCP read');
      }

      hasDispatched = true;
    },
  });
}

type Authorization = { readonly isCall: boolean; readonly destination: URL };

type Credentials = McpDispatchAuthority & {
  readonly token: Redacted.Redacted | null;
  readonly identity: Awaited<ReturnType<typeof issueManagedMcpIdentity>>;
};

type Transport = {
  readonly url: URL;
  readonly settings: Pick<ManagedMcpSettings, 'allowedHostnames' | 'privateHostnames'>;
  readonly signal: AbortSignal | undefined;
  readonly authorize: (request: Authorization) => Promise<Credentials>;
  readonly beforeDispatch: ((authority: McpDispatchAuthority) => Promise<void>) | undefined;
};

async function connectMcp({ url, settings, signal, authorize, beforeDispatch }: Transport): Promise<Connection> {
  const secrets = new Set<string>();
  const status = { isAuthenticationFailed: false, isSse: false, hasRejectedPost: false, isResponseTruncated: false };

  const request = boundedToolFetch({
    signal,
    maximumBytes: MCP_RESPONSE_BUFFER_BYTES,
    onExceeded() {
      status.isResponseTruncated = true;
    },
  });

  const guardedFetch: typeof fetch = async (input, init) => {
    const destination = requestUrl(input);

    if (destination.href !== url.href) {
      const allowsSsePost = status.isSse && init?.method === HttpMethod.Post;

      if (!allowsSsePost || !isSseDestination(destination, url)) {
        throw new Error('Managed MCP transport destination changed');
      }
    }

    await verifyManagedHost({ url: destination, ...settings });

    const isCall = typeof init?.body === 'string' && isToolCall(JSON.parse(init.body));
    const headers = new Headers(init?.headers);
    let credentials: Credentials;

    try {
      signal?.throwIfAborted();
      credentials = await authorize({ isCall, destination });
      const { token, identity } = credentials;

      if (token !== null && identity?.header !== 'Authorization') {
        const value = Redacted.value(token);

        headers.set(HttpHeader.Authorization, `Bearer ${value}`);
        secrets.add(value);
      }

      if (identity !== null) {
        const value = Redacted.value(identity.value);

        headers.set(identity.header, value);
        secrets.add(value.replace(/^Bearer /u, ''));
      }
    } catch {
      status.isAuthenticationFailed = true;

      throw new ManagedMcpAuthenticationError('MCP authorization failed');
    }

    if (isCall) {
      if (beforeDispatch === undefined) {
        throw new Error('MCP discovery cannot invoke a tool');
      }

      await beforeDispatch({ isSealedExoRun: credentials.isSealedExoRun });
    }

    signal?.throwIfAborted();

    const response = await request(input, { ...init, headers });

    if (!isCall && init?.method === HttpMethod.Post && rejectedPostResponses.has(response.status)) {
      status.hasRejectedPost = true;
    }

    status.isAuthenticationFailed ||= authorizationFailures.has(response.status);

    return response;
  };

  async function open(type: 'http' | 'sse') {
    return await createMCPClient({
      transport: { type, url: url.href, fetch: guardedFetch },
      maxRetries: 0,
      initializationOptions: mcpRequestOptions(signal),
    });
  }

  async function negotiate() {
    try {
      return await open('http');
    } catch (error) {
      if (!status.hasRejectedPost || status.isAuthenticationFailed) {
        throw error;
      }

      status.isSse = true;

      return await open('sse');
    }
  }

  try {
    const client = await negotiate();

    return {
      client,
      secrets,
      get isResponseTruncated() {
        return status.isResponseTruncated;
      },
      get isAuthenticationFailed() {
        return status.isAuthenticationFailed;
      },
    };
  } catch (error) {
    if (status.isAuthenticationFailed) {
      throw new ManagedMcpAuthenticationError('MCP authorization failed');
    }

    throw error;
  }
}

export function mcpRequestOptions(signal?: AbortSignal) {
  const options = { timeout: TOOL_REQUEST_TIMEOUT_MS, maxTotalTimeout: TOOL_REQUEST_TIMEOUT_MS };

  if (signal === undefined) {
    return options;
  }

  return { ...options, signal };
}

export async function managedMcpDefinitions(client: MCPClient, signal?: AbortSignal) {
  const tools: ListToolsResult['tools'] = [];
  const seen = new Set<string>();
  const page: { cursor?: string } = {};

  for (let pageIndex = 0; pageIndex < MCP_MAX_LIST_PAGES; pageIndex += 1) {
    const entries = await client.listTools({ params: page, options: mcpRequestOptions(signal) });

    tools.push(...entries.tools);

    if (tools.length > MCP_MAX_TOOLS) {
      throw new Error('MCP tool limit exceeded');
    }

    if (entries.nextCursor === undefined || entries.nextCursor === '') {
      return tools;
    }

    if (seen.has(entries.nextCursor)) {
      throw new Error('MCP tool cursor repeated');
    }

    seen.add(entries.nextCursor);

    page.cursor = entries.nextCursor;
  }

  throw new Error('MCP tool page limit exceeded');
}

export async function closeManagedMcp(client: MCPClient): Promise<void> {
  // Remote session teardown cannot change the outcome of a completed tool call.
  await client.close().catch(() => undefined);
}
