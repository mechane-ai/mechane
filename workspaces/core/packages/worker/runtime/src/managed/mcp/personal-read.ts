import type { CallToolResult } from '@ai-sdk/mcp';
import { BYTES_PER_KIBIBYTE } from '@mechane/records';
import { TOOL_REQUEST_TIMEOUT_MS } from '../../tools/constants.ts';
import { closeManagedMcp, connectPersonalMcp, managedMcpDefinitions, mcpRequestOptions } from './transport.ts';
import type { PersonalMcpTarget } from './transport.ts';

type PersonalRead = PersonalMcpTarget & {
  readonly toolName: string;
  readonly allowedTools: ReadonlyArray<string>;
  readonly input: Readonly<Record<string, unknown>>;
};

const TEXT_MAX_BYTES = 16 * BYTES_PER_KIBIBYTE;

function readText(result: CallToolResult, secrets: ReadonlySet<string>): string {
  if ('toolResult' in result || result.isError) {
    throw new Error('Invalid personal MCP result');
  }

  const blocks: Array<string> = [];

  for (const block of result.content) {
    if (block.type === 'text' && typeof block['text'] === 'string') {
      blocks.push(block['text']);
    }
  }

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

    const deadline = AbortSignal.any([signal, AbortSignal.timeout(TOOL_REQUEST_TIMEOUT_MS)]);
    deadline.throwIfAborted();

    const connection = await connectPersonalMcp({ serverUrl, authorize, signal: deadline });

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
        options: mcpRequestOptions(deadline),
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
