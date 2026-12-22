import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createRegistry, defineExtension, GenerationTask, hook } from '@earendil-works/pi-durable';
import type { Extension, Harness } from '@earendil-works/pi-durable';
import { Schema } from 'effect';
import type { WithControl } from '../actor/types.ts';
import type { RuntimeConfiguration } from '../config.ts';
import { coordinatorTools } from './delegation/coordinator.ts';
import type { createExecutionGate } from './execution-gate.ts';
import { waitManagedTool } from './external-tools.ts';
import { executeManagedMcpCall } from './mcp/dispatch.ts';
import { sessionMcpContext, toolDescriptors } from './mcp/registry.ts';
import type { McpProjection } from './mcp/registry.ts';
import { recordManagedRetry } from './model-retries.ts';
import { nativeContentHooks } from './native-compaction.ts';
import type { DispatchControl } from './native-dispatch.ts';
import { waitForOwner } from './ownership.ts';
import { managedToolExtension } from './pi-tools.ts';
import type { GenerationRegistry } from './preview-output.ts';
import { prepareProgramTool } from './program-tool.ts';
import type { ProgramAuthor } from './program-tool.ts';
import { ManagedWireObject } from './protocol.ts';
import type { ManagedAgentScope } from './protocol.ts';
import { ActiveNativeSessions, enqueue, release, Sessions, sessionState, Slot } from './scheduler.ts';
import { preserveManagedSystemMessages } from './system-message.ts';
import type { ManagedToolEvaluator } from './tools/auto-policy.ts';
import { unavailableToolEvents } from './tools/unavailable-tool-events.ts';

type ExtensionOwner = {
  readonly authorProgram: ProgramAuthor;
  readonly generations: GenerationRegistry;
  readonly configuration: RuntimeConfiguration;
  readonly scope: ManagedAgentScope;
  readonly withControl: WithControl;
  readonly harness: () => Harness;
  readonly identity: ReturnType<typeof createExecutionGate>;
  readonly wake: () => void;
  readonly evaluate: ManagedToolEvaluator;
  readonly dispatch: DispatchControl;
};

function generationHook(owner: ExtensionOwner, id: string) {
  return hook(GenerationTask, {
    async beforeRequest(_request, api, context) {
      const harness = owner.harness();

      await harness.commit(async (transaction) => {
        await recordManagedRetry(transaction, id, api.taskId);

        const state = await sessionState(transaction, id);

        const suspended = state.interrupt !== null || state.waiting !== null;

        if (state.activeEvent === null || state.isArchived || suspended) {
          throw new Error('The session cannot dispatch a model call');
        }

        if (state.conversation === api.conversationId) {
          owner.generations.mark(context.abortSignal, { sessionId: id, taskId: api.taskId });
        }

        const slot = await transaction.doc(Slot);

        if (slot.owner === id && slot.head !== null) {
          await release(transaction, id);
          await enqueue(transaction, id);
        }
      }, context);
      owner.wake();
      await waitForOwner(harness, id, context);
    },
  });
}

type SessionTools = { readonly id: string; readonly tools: string; readonly coordinator: string };
type Program = Awaited<ReturnType<typeof prepareProgramTool>>;

type InstallForTurnInput = {
  readonly session: Awaited<ReturnType<typeof sessionState>>;
  readonly projection: McpProjection;
};
type InstallInput = {
  readonly session: SessionTools;
  readonly projection: McpProjection;
  readonly program?: Program | undefined;
};
type SessionToolsInput = InstallInput & {
  readonly owner: ExtensionOwner;
  readonly runtime: ReturnType<typeof sessionMcpContext>;
};

function sessionTools({ owner, session, projection, runtime, program }: SessionToolsInput) {
  const harness = owner.harness();
  const execution = { wake: owner.wake, exclusive: owner.identity.run, ...owner.dispatch };
  const toolset = managedToolExtension({
    sessionId: session.id,
    tools: Schema.decodeUnknownSync(Schema.Array(ManagedWireObject))(JSON.parse(session.tools)),
    discovered: toolDescriptors(projection),
    web: owner.configuration.managedWeb,
    async dispatch({ call, context }) {
      const request = { ...execution, call, context, harness, evaluate: owner.evaluate };

      if (call.kind === 'mcp') {
        return await executeManagedMcpCall({ ...request, runtime });
      }

      return await waitManagedTool(request);
    },
  });

  const delegation = coordinatorTools({
    sessionId: session.id,
    scope: owner.scope,
    roster: session.coordinator,
    harness: owner.harness,
    ...execution,
  });

  const tools = [...(toolset.tools ?? []), ...delegation];

  if (program != null) {
    tools.push(program.registration);
  }

  return { ...toolset, tools };
}

type RestoreSessionExtensionsInput = {
  readonly harness: Harness;
  readonly extensions: ReturnType<typeof createSessionExtensions>;
  readonly onUnbudgeted: (id: string) => void;
};

export async function restoreSessionExtensions({ harness, extensions, onUnbudgeted }: RestoreSessionExtensionsInput) {
  for (const id of await ActiveNativeSessions.all(harness)) {
    const state = await harness.snapshot(Sessions, id, BACKGROUND_CONTEXT);

    if (state !== undefined) {
      if (state.isUnbudgeted === true) {
        onUnbudgeted(state.publicSessionId);
      }

      await extensions.installForTurn({ session: state, projection: state });
    }
  }
}

export function createSessionExtensions(owner: ExtensionOwner) {
  const registry = createRegistry();
  const installed = new Map<string, { readonly key: string; readonly extension: Extension }>();

  function mcpContext(projection: McpProjection) {
    const { configuration, scope, withControl } = owner;

    return sessionMcpContext(projection, { settings: configuration.managedMcp, scope, withControl });
  }

  async function installForTurn({ session, projection }: InstallForTurnInput) {
    const execution = { ...owner, harness: owner.harness(), exclusive: owner.identity.run, ...owner.dispatch };
    const program = await prepareProgramTool({ owner: execution, state: session });

    return install({ session, projection, program });
  }

  function install({ session, projection, program }: InstallInput): Extension {
    const key = JSON.stringify([
      session.tools,
      session.coordinator,
      projection.mcpServers,
      projection.mcpDescriptors,
      program?.eventId,
      program?.registration.parameters,
    ]);
    const prior = installed.get(session.id);

    if (prior?.key === key) {
      return prior.extension;
    }

    const harness = owner.harness();
    const runtime = mcpContext(projection);
    const toolset = sessionTools({ owner, session, projection, runtime, program });

    const extension = defineExtension({
      ...toolset,
      hooks: [
        ...(toolset.hooks ?? []),
        unavailableToolEvents(harness, session.id),
        preserveManagedSystemMessages,
        ...nativeContentHooks(harness, session.id),
        generationHook(owner, session.id),
      ],
    });

    registry.install(extension);
    installed.set(session.id, { key, extension });

    return extension;
  }

  return { registry, mcpContext, install, installForTurn };
}
