import { managedDocument, ManagedStoreError } from '@mechane/authority-store';
import type { ManagedDocument, ManagedScope, StoreContext } from '@mechane/authority-store';
import { HttpStatusCode } from '@mechane/records';
import { agentDefinition, validateEffectiveToolsets } from './agent-definition.ts';
import { loadAgent } from './agent-lookup.ts';
import type { AgentLookup, AgentRow } from './agent-lookup.ts';
import type { DeploymentRunError } from './deployment-errors.ts';
import { resolveAgentSkills } from './skills.ts';

function archivedAgentError(message: string): ManagedStoreError & DeploymentRunError {
  const failure = new ManagedStoreError(HttpStatusCode.BadRequest, message);

  return Object.assign(failure, { type: 'agent_archived_error' } as const);
}

type AgentSnapshotInput = {
  readonly context: StoreContext;
  readonly scope: ManagedScope;
  readonly id: string;
  readonly version: number;
  readonly definition: ManagedDocument;
};

async function agentSnapshot({
  context,
  scope,
  id,
  version,
  definition,
}: AgentSnapshotInput): Promise<ManagedDocument> {
  const skills = await resolveAgentSkills({ context, scope, skills: definition['skills'], shouldPinLatest: true });
  const { metadata: _metadata, multiagent: _multiagent, ...settings } = definition;

  return { ...settings, type: 'agent', id, version, skills };
}

type ChildMember = { readonly agent: ManagedDocument; readonly id: string; readonly runtimeId: string };

type ResolveChildInput = {
  readonly context: StoreContext;
  readonly scope: ManagedScope;
  readonly entry: unknown;
  readonly row: AgentRow;
  readonly primary: ManagedDocument;
};

async function resolveChild({ context, scope, entry, row, primary }: ResolveChildInput): Promise<ChildMember> {
  const reference = managedDocument(entry, 'agent');
  const id = reference['id'];
  const version = reference['version'];

  if (typeof id !== 'string' || typeof version !== 'number') {
    throw new TypeError('Invalid stored coordinator reference');
  }

  if (id === row.id && version === row.version) {
    return { agent: primary, id, runtimeId: row.runtime_id };
  }

  const child = await loadAgent(context, { scope, id, version }, 'share');

  if (child.archived_at !== null) {
    throw archivedAgentError('Cannot start a session with an archived subagent');
  }

  const agent = await agentSnapshot({
    context,
    scope,
    id: child.id,
    version: child.version,
    definition: child.definition,
  });

  return { agent, id: child.id, runtimeId: child.runtime_id };
}

type PinManagedAgentInput = AgentLookup & {
  readonly context: StoreContext;
  readonly overrides?: ManagedDocument | undefined;
};

type PinnedAgent = {
  readonly agent: ManagedDocument;
  readonly runtimeMechId: string;
  readonly childRuntimeMechIds: Readonly<Record<string, string>>;
};

export async function pinManagedAgent({
  context,
  scope,
  id,
  version,
  overrides = {},
}: PinManagedAgentInput): Promise<PinnedAgent> {
  const row = await loadAgent(context, { scope, id, version }, 'share');

  if (row.archived_at !== null) {
    throw archivedAgentError('Cannot start a session with an archived agent');
  }

  const definition = agentDefinition({ previous: row.definition, patch: overrides, isOverride: true });

  validateEffectiveToolsets({ definition });

  const primary = await agentSnapshot({ context, scope, id, version: row.version, definition });
  const childRuntimeMechIds: Record<string, string> = {};
  const coordinator = definition['multiagent'];

  if (coordinator === null) {
    return { runtimeMechId: row.runtime_id, childRuntimeMechIds, agent: { ...primary, multiagent: null } };
  }

  const parsed = managedDocument(coordinator, 'multiagent');

  async function resolveMembers(roster: unknown): Promise<ReadonlyArray<ManagedDocument>> {
    if (!Array.isArray(roster)) {
      throw new TypeError('Stored coordinator is missing its roster');
    }

    const members: Array<ManagedDocument> = [];

    for (const entry of roster) {
      const member = await resolveChild({ context, scope, entry, row, primary });

      members.push(member.agent);

      childRuntimeMechIds[member.id] = member.runtimeId;
    }

    return members;
  }

  if (parsed['type'] === 'multiagent_20261001') {
    const subagents = managedDocument(parsed['subagents'], 'subagents');

    if (subagents['type'] !== 'enabled') {
      return { runtimeMechId: row.runtime_id, childRuntimeMechIds, agent: { ...primary, multiagent: parsed } };
    }

    const agents = await resolveMembers(subagents['predefined_agents']);

    return {
      runtimeMechId: row.runtime_id,
      childRuntimeMechIds,
      agent: { ...primary, multiagent: { ...parsed, subagents: { ...subagents, predefined_agents: agents } } },
    };
  }

  const agents = await resolveMembers(parsed['agents']);

  return {
    runtimeMechId: row.runtime_id,
    childRuntimeMechIds,
    agent: { ...primary, multiagent: { type: 'coordinator', agents } },
  };
}
