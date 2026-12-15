import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { Redacted, Schema } from 'effect';
import { TOOL_REQUEST_TIMEOUT_MS } from '../../tools/constants.ts';
import { managedMcpUrl } from './settings.ts';
import { closeManagedMcp, connectMcp, managedMcpDefinitions } from './transport.ts';

type PersonalRead = {
  readonly serverUrl: string;
  readonly allowedHosts: ReadonlyArray<string>;
  readonly toolName: string;
  readonly allowedTools: ReadonlyArray<string>;
  readonly input: Readonly<Record<string, unknown>>;
  readonly authorize: () => Promise<Redacted.Redacted>;
  readonly signal: AbortSignal;
};

const TEXT_MAX_BYTES = 16 * BYTES_PER_KIBIBYTE;
const TextBlock = Schema.Struct({ type: Schema.Literal('text'), text: Schema.String });
const Result = Schema.Struct({
  content: Schema.Array(Schema.Unknown),
  isError: Schema.optional(Schema.Literal(false)),
});

function readText(raw: unknown, secrets: ReadonlySet<string>): string {
  if (!Schema.is(Result)(raw)) {
    throw new Error('Invalid personal MCP result');
  }

  const blocks = raw.content.filter(Schema.is(TextBlock)).map((block) => block.text);
  const text = blocks.join('\n');
  const joined = blocks.join('');

  if (text.trim().length === 0 || [...secrets].some((secret) => text.includes(secret) || joined.includes(secret))) {
    throw new Error('Invalid personal MCP response');
  }

  if (new TextEncoder().encode(text).byteLength > TEXT_MAX_BYTES) {
    return 'The result is too large to display. Try a narrower request.';
  }

  return text;
}

export async function readPersonalMcp({
  serverUrl,
  allowedHosts,
  toolName,
  allowedTools,
  input,
  authorize,
  signal,
}: PersonalRead): Promise<string> {
  try {
    if (!allowedTools.includes(toolName) || toolName.length === 0) {
      throw new Error('Unapproved MCP read');
    }

    const settings = {
      allowedHostnames: new Set(allowedHosts),
      privateHostnames: new Set<string>(),
      agentIdentity: null,
      maxResultBytes: TEXT_MAX_BYTES,
    };
    const url = managedMcpUrl(serverUrl, settings);
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(TOOL_REQUEST_TIMEOUT_MS)]);
    deadline.throwIfAborted();

    let hasDispatched = false;

    const connection = await connectMcp({
      settings,
      url,
      signal: deadline,
      async authorize() {
        const token = await authorize();

        if (Redacted.value(token).trim().length === 0) {
          throw new Error('Missing MCP authorization');
        }

        return { token, identity: null };
      },
      async beforeDispatch() {
        if (hasDispatched) {
          throw new Error('Repeated MCP read');
        }

        hasDispatched = true;
      },
    });

    try {
      const definitions = await managedMcpDefinitions(connection.client, deadline);
      const matches = definitions.filter((definition) => definition.name === toolName);
      const hints = matches[0]?.annotations;

      if (matches.length !== 1 || hints?.readOnlyHint !== true || hints.destructiveHint === true) {
        throw new Error('Unavailable MCP read');
      }

      const result = await connection.client.callTool({
        name: toolName,
        arguments: input,
        options: { signal: deadline, timeout: TOOL_REQUEST_TIMEOUT_MS, maxTotalTimeout: TOOL_REQUEST_TIMEOUT_MS },
      });

      deadline.throwIfAborted();

      return readText(result, connection.secrets);
    } finally {
      await closeManagedMcp(connection.client);
    }
  } catch {
    throw new Error('The personal MCP read failed.');
  }
}
