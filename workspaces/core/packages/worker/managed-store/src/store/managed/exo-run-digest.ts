import { isManagedDocument, StoredText } from '@mechane/authority-store';
import type { ManagedDocument } from '@mechane/authority-store';
import { Schema } from 'effect';
import { createHash } from 'node:crypto';

const Coordinator = Schema.Struct({ agents: Schema.Array(Schema.Unknown) });
const Subagents = Schema.Struct({ subagents: Schema.Struct({ predefined_agents: Schema.Array(Schema.Unknown) }) });
const McpServer = Schema.Struct({ name: StoredText, url: StoredText });

const ToolPolicy = Schema.Struct({
  default_config: Schema.Struct({ permission_policy: Schema.Struct({ type: StoredText }) }),
});

function callableAgentCount(multiagent: unknown): number {
  if (Schema.is(Coordinator)(multiagent)) {
    return multiagent.agents.length;
  }

  if (Schema.is(Subagents)(multiagent)) {
    return multiagent.subagents.predefined_agents.length;
  }

  return 0;
}

// The toolset's own permission policy is its default configuration, which every resolved toolset stores.
function toolEntry(raw: unknown) {
  if (!isManagedDocument(raw)) {
    return [null, null, null];
  }

  const entry = [raw['type'] ?? null, raw['mcp_server_name'] ?? null];

  if (Schema.is(ToolPolicy)(raw)) {
    return [...entry, raw.default_config.permission_policy.type];
  }

  return [...entry, null];
}

function modelId(model: unknown): unknown {
  if (isManagedDocument(model)) {
    return model['id'] ?? null;
  }

  return model ?? null;
}

function listOf(value: unknown): ReadonlyArray<unknown> {
  if (Array.isArray(value)) {
    return value;
  }

  return [];
}

/**
 * The sealed digest of a pinned agent version: SHA-256 over the UTF-8 JSON of `[model, system, tools, servers,
 * skillCount, callableAgentCount]`, each list in stored order.
 */
export function exoRunDigest(definition: ManagedDocument): string {
  const tools = listOf(definition['tools']).map(toolEntry);
  const servers = listOf(definition['mcp_servers']).map((server) => {
    const decoded = Schema.decodeUnknownSync(McpServer)(server);

    return [decoded.name, decoded.url];
  });

  const sealed = [
    modelId(definition['model']),
    definition['system'] ?? null,
    tools,
    servers,
    listOf(definition['skills']).length,
    callableAgentCount(definition['multiagent']),
  ];

  return `sha256:${createHash('sha256').update(JSON.stringify(sealed), 'utf8').digest('hex')}`;
}
