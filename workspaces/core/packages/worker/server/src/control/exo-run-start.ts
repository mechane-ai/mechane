import { ManagedStoreError } from '@mechane/control-store';
import { managedModelSettings, ManagedRuntimeError } from '@mechane/model-gateway';
import { catalog, ExoRunRefusal, ExoRunUnavailable, KeyUnrecognized, RequestInvalid } from '@mechane/protocol';
import type { OperationInput } from '@mechane/protocol';
import { HttpStatusCode } from '@mechane/records';
import { validatedOperation } from '@mechane/runtime';
import { Redacted, Schema } from 'effect';
import { reportSessionDeliveryFailure } from '../http/failure.ts';
import { normalizeManagedAgentFields } from '../managed/agents.ts';
import { deploymentExecutionServices } from '../managed/deployments.ts';
import { ManagedHttpError } from '../managed/http-error.ts';
import { getSessionRuntime } from '../managed/session-runtime.ts';
import type { ManagedRequest } from '../managed/types.ts';
import { sha256Hex } from '../managed/upload.ts';

type Services = Pick<ManagedRequest, 'store' | 'sessions' | 'configuration' | 'scheduleSessionOpen'>;
type RunInput = typeof catalog.startExoRun.body.Type;
type DefinitionInput = Pick<Services, 'configuration'> & { readonly input: RunInput };

/** The only tool server a sealed exo run receives. exo checks the digest of this definition before its bearer works. */
const EXO_SERVER_NAME = 'exo';

function sealedDefinition({ input, configuration }: DefinitionInput) {
  return normalizeManagedAgentFields(
    {
      name: `exo-${input.tier}`,
      model: input.agent.model,
      system: input.agent.system,
      tools: [
        {
          type: 'mcp_toolset',
          mcp_server_name: EXO_SERVER_NAME,
          default_config: { permission_policy: { type: 'always_allow' } },
        },
      ],
      mcp_servers: [{ type: 'url', name: EXO_SERVER_NAME, url: input.mcp.url }],
      skills: [],
      multiagent: null,
    },
    configuration,
  );
}

function failureStatus(error: unknown): number | null {
  const isManaged = error instanceof ManagedStoreError || error instanceof ManagedHttpError;

  if (isManaged || error instanceof ManagedRuntimeError) {
    return error.status;
  }

  return null;
}

// Managed resource failures keep their meaning for exo: a refused definition is invalid, a lost race is retried.
function publicFailure(error: unknown): unknown {
  const status = failureStatus(error);

  if (status === HttpStatusCode.BadRequest && error instanceof Error) {
    return new RequestInvalid({ reason: error.message });
  }

  if (status === HttpStatusCode.Conflict) {
    return new ExoRunUnavailable({ type: ExoRunRefusal.Busy });
  }

  return error;
}

type Execution = ReturnType<typeof deploymentExecutionServices>;

function promptEvents(prompt: string) {
  return [{ type: 'user.message', content: [{ type: 'text', text: prompt }] }];
}

type StartRequest = {
  readonly services: Services;
  readonly execution: Execution;
  readonly input: OperationInput<typeof catalog.startExoRun>;
  readonly tokenHash: string;
  readonly initialEvents: ReturnType<typeof promptEvents>;
};

async function startRun({ services, execution, input, tokenHash, initialEvents }: StartRequest) {
  const { store, configuration } = services;
  const request = Schema.encodeSync(catalog.startExoRun.body)(input);
  const canonical = JSON.stringify(request);
  const bytes = new TextEncoder().encode(canonical);
  const requestDigest = await sha256Hex(bytes);

  const receipt = await store.managed.exoRuns.start({
    workspaceId: input.workspaceId,
    sessionId: input.sessionId,
    tokenHash,
    occurrenceId: input.occurrenceId,
    runId: input.runId,
    tier: input.tier,
    agent: {
      definition: sealedDefinition({ input, configuration }),
      normalizeModel: (value) => managedModelSettings({ offers: configuration.model.offers, value }),
    },
    mcpUrl: input.mcp.url,
    bearer: Redacted.make(input.mcp.bearer),
    budgetCents: input.budgetCents,
    requestDigest,
    deadline: request.deadline ?? null,
    initialEvents,
    environmentDefaults: configuration.sandbox,
    validators: execution.sessionValidators,
  });

  if (!receipt.isReplayed) {
    services.scheduleSessionOpen({ scope: receipt.scope, id: receipt.sessionId });
  }

  return {
    session_id: receipt.sessionId,
    deployment_id: receipt.deploymentId,
    deployment_run_id: receipt.deploymentRunId,
    sealed_digest: receipt.sealedDigest,
    replayed: receipt.isReplayed,
  };
}

export function createExoRunOperations(services: Services) {
  const execution = deploymentExecutionServices(services);

  return {
    cancelExoRun: validatedOperation({
      operation: catalog.cancelExoRun,
      run: async ({ caller, input }) => {
        if (caller.authKind !== 'exo_wake') {
          throw new KeyUnrecognized({});
        }

        const target = await services.store.managed.exoRuns.cancel({ ...input, tokenHash: caller.tokenHash });

        // The store has already blocked new dispatch. An interrupt can also stop work in progress.
        if (target !== null) {
          const { scope, sessionId } = target;

          try {
            const runtime = await getSessionRuntime({ ...services, scope }, sessionId);

            await runtime.send({ sessionId, senderId: scope.principalId, events: [{ type: 'user.interrupt' }] });
          } catch (failure) {
            reportSessionDeliveryFailure({ operation: 'dispatch', workspaceId: scope.workspaceId, sessionId, failure });
          }
        }

        return { cancelled: true };
      },
    }),
    startExoRun: validatedOperation({
      operation: catalog.startExoRun,
      run: async ({ input, caller }) => {
        if (caller.authKind !== 'exo_wake') {
          throw new KeyUnrecognized({});
        }

        const initialEvents = promptEvents(input.prompt);

        execution.preflightEvents(initialEvents);

        try {
          return await startRun({ services, execution, input, tokenHash: caller.tokenHash, initialEvents });
        } catch (error) {
          throw publicFailure(error);
        }
      },
    }),
  };
}
