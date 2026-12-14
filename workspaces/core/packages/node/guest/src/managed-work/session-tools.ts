import type { EnvironmentWorkerTools } from '@anthropic-ai/sdk/lib/environments/worker';
import type { BetaRunnableTool } from '@anthropic-ai/sdk/lib/tools/BetaRunnableTool';
import { betaAgentToolset20260401 } from '@anthropic-ai/sdk/tools/agent-toolset/node';
import { ModelToolCallId } from '@mechane/records';
import type { ManagedWorkerClaim } from '@mechane/sandbox-wire';
import { capturePromise } from '@mechane/utilities';
import { Option, Predicate, Result } from 'effect';
import { createSessionOutputExporter, prepareManagedGitCheckout } from './checkout.ts';
import { readCommandEnvironment } from './command-environment.ts';
import type { startComputerRelay } from './computer-relay.ts';
import { installedBash } from './installed-bash.ts';
import type { RunInstalledCommand } from './installed-bash.ts';
import type { ToolDurability } from './tool-result-transport.ts';

const BASH = 'bash';
const READ_ONLY_TOOLS: ReadonlySet<string> = new Set(['read', 'glob', 'grep']);
const MOUNTED_RESOURCE_TYPES: ReadonlySet<string> = new Set(['github_repository', 'file']);

type SessionTools = {
  readonly workdir: string;
  readonly origin: string;
  readonly sessionId: ManagedWorkerClaim['sessionId'];
  readonly token: string;
  readonly shell: Readonly<Record<string, string>>;
  readonly transport: typeof fetch;
  readonly computer: Awaited<ReturnType<typeof startComputerRelay>>;
  readonly runCommand: RunInstalledCommand;
  readonly signal: AbortSignal;
  readonly durability: ToolDurability;
};

type Mounted = Awaited<ReturnType<typeof prepareManagedGitCheckout>>;
type Mount = Promise<Result.Result<Mounted, unknown>>;
type SessionToolFactory = Exclude<EnvironmentWorkerTools, ReadonlyArray<BetaRunnableTool>>;
type InstalledTools = { readonly tools: SessionToolFactory; readonly close: () => Promise<void> };

export function installedSessionTools({
  workdir,
  origin,
  sessionId,
  token,
  shell,
  transport,
  computer,
  runCommand,
  signal,
  durability,
}: SessionTools): InstalledTools {
  const mount = { pending: Option.none<Mount>() };
  const exporter = createSessionOutputExporter({ origin, token, transport, workspace: workdir, signal });

  function access({
    signal: commandSignal,
    wakeToolId,
  }: Pick<Request, 'signal'> & { readonly wakeToolId: Option.Option<ModelToolCallId> }): ReturnType<
    typeof readCommandEnvironment
  > {
    return readCommandEnvironment({ origin, sessionId, token, transport, signal: commandSignal, wakeToolId });
  }

  const tools: SessionToolFactory = (context) => {
    const standard = betaAgentToolset20260401(context).map((tool) => {
      if (tool.name === BASH) {
        return installedBash({ context, tool, shell, workdir, computer, access, signal, runCommand });
      }

      return tool;
    });

    const { session } = context;

    const hasMountedResources =
      !Predicate.isUndefined(session) &&
      session.resources.some((resource) => MOUNTED_RESOURCE_TYPES.has(resource.type));

    let pendingMount: Option.Option<Mount> = Option.none();

    if (hasMountedResources && !Predicate.isUndefined(session)) {
      const pending = Option.getOrElse(mount.pending, () => {
        const promise = prepareManagedGitCheckout({
          origin,
          sessionId,
          session,
          token,
          transport,
          workspace: workdir,
          signal,
        });

        return capturePromise({ promise });
      });

      mount.pending = Option.some(pending);
      pendingMount = Option.some(pending);
    }

    return standard.map((tool): BetaRunnableTool => ({
      ...tool,
      async run(input: unknown, toolContext) {
        if (Option.isSome(pendingMount)) {
          const mounted = await pendingMount.value;

          Result.getOrThrow(mounted);
        }

        signal.throwIfAborted();

        const invocationSignal = Option.fromNullishOr(toolContext).pipe(
          Option.flatMap((invocation) => Option.fromNullishOr(invocation.signal)),
        );

        if (Option.isSome(invocationSignal)) {
          invocationSignal.value.throwIfAborted();
        }

        async function invokeTool(): Promise<Awaited<ReturnType<BetaRunnableTool['run']>>> {
          return await tool.run(input, toolContext);
        }

        const runPromise = invokeTool();
        const result = await capturePromise({ promise: runPromise });

        await exporter.flush();

        const invocation = Option.fromNullishOr(toolContext);
        const isMountReady = !hasMountedResources || durability.isMountSaved();

        const isRead = isMountReady && READ_ONLY_TOOLS.has(tool.name);

        if (isRead && Option.isSome(invocation) && Result.isSuccess(result)) {
          const toolId = ModelToolCallId.make(invocation.value.toolUse.id);

          durability.markReadOnly({ toolId });
        }

        return Result.getOrThrow(result);
      },
      async close() {
        await exporter.flushOnce();

        if (!Predicate.isUndefined(tool.close)) {
          await tool.close();
        }
      },
    }));
  };

  async function close(): Promise<void> {
    if (Option.isSome(mount.pending)) {
      const settled = await mount.pending.value;

      if (Result.isSuccess(settled)) {
        await settled.success.close();
      }
    }
  }

  return { tools, close };
}
