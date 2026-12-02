import { deploymentSchedule } from '@mechane/control-store';
import { HttpStatusCode } from '@mechane/records';
import { assertManagedBudgetModels, preflightManagedEvents } from '@mechane/runtime';
import { Schema } from 'effect';
import { executeDeploymentRun } from '../control/deployment-delivery.ts';
import type { DeploymentExecutionServices } from '../control/deployment-delivery.ts';
import { ManagedHttpError } from './http-error.ts';
import { managedPageQuery } from './page-query.ts';
import { validatePinnedAgent } from './sessions.ts';
import type { ManagedRequest } from './types.ts';

const DeploymentListFilters = Schema.Struct({
  agent_id: Schema.optionalKey(Schema.String),
  status: Schema.optionalKey(Schema.Literals(['active', 'paused'])),
});

const DeploymentRunFilters = Schema.Struct({
  deployment_id: Schema.optionalKey(Schema.String),
  trigger_type: Schema.optionalKey(Schema.Literals(['schedule', 'manual'])),
  has_error: Schema.optionalKey(Schema.Boolean),
});

function deploymentListQuery(query: ManagedRequest['query']) {
  const { agent_id: agentId, status } = Schema.decodeUnknownSync(DeploymentListFilters)(query);

  return {
    ...managedPageQuery(query),
    ...(agentId !== undefined && { agentId }),
    ...(status !== undefined && { status }),
  };
}

function deploymentRunQuery(query: ManagedRequest['query']) {
  const {
    deployment_id: deploymentId,
    trigger_type: triggerType,
    has_error: hasError,
  } = Schema.decodeUnknownSync(DeploymentRunFilters)(query);

  return {
    ...managedPageQuery(query),
    ...(deploymentId !== undefined && { deploymentId }),
    ...(triggerType !== undefined && { triggerType }),
    ...(hasError !== undefined && { hasError }),
  };
}

function deploymentValidators(configuration: ManagedRequest['configuration']) {
  return {
    allowedGitHostnames: configuration.managedGit.allowedHostnames,
    validatePinnedAgent: (pinned: ManagedRequest['body']) => validatePinnedAgent(pinned, configuration),
    validateBudgetModels: (pinned: ManagedRequest['body']) => assertManagedBudgetModels(configuration, pinned),
  };
}

export function deploymentExecutionServices(
  input: Pick<ManagedRequest, 'store' | 'configuration' | 'scheduleSessionOpen'>,
): DeploymentExecutionServices {
  return {
    store: input.store,
    preflightEvents: (events) => {
      preflightManagedEvents(events, true);
    },
    sessionValidators: deploymentValidators(input.configuration),
    scheduleSessionOpen: input.scheduleSessionOpen,
  };
}

export async function handleDeployments(input: ManagedRequest): Promise<unknown> {
  const { operation, params, query, body, scope, store, configuration } = input;
  const deployments = store.managed.deployments;

  switch (operation) {
    case 'BetaCreateDeployment':
      preflightManagedEvents(body['initial_events'], true);
      deploymentSchedule.validate(body['schedule']);

      return await deployments.create({ scope, body, ...deploymentValidators(configuration) });
    case 'BetaListDeployments':
      return await deployments.list({ scope, query: deploymentListQuery(query) });
    case 'BetaListDeploymentRuns':
      return await deployments.runs.list({ scope, query: deploymentRunQuery(query) });
    case 'BetaGetDeploymentRun': {
      const runId = params['deployment_run_id'];

      if (runId === undefined || runId.length === 0) {
        throw new ManagedHttpError(HttpStatusCode.BadRequest, 'A deployment run ID is required');
      }

      return await deployments.runs.get({ scope, id: runId });
    }
    default:
      break;
  }

  const id = params['deployment_id'];

  if (id === undefined || id.length === 0) {
    throw new ManagedHttpError(HttpStatusCode.BadRequest, 'A deployment ID is required');
  }

  const target = { scope, id };

  switch (operation) {
    case 'BetaGetDeployment':
      return await deployments.get(target);
    case 'BetaUpdateDeployment':
      if (body['initial_events'] !== undefined) {
        preflightManagedEvents(body['initial_events'], true);
      }

      if (body['schedule'] !== undefined) {
        deploymentSchedule.validate(body['schedule']);
      }

      return await deployments.update({ ...target, body, ...deploymentValidators(configuration) });
    case 'BetaArchiveDeployment':
      return await deployments.archive(target);
    case 'BetaPauseDeployment':
      return await deployments.pause(target);
    case 'BetaUnpauseDeployment':
      return await deployments.unpause(target);
    case 'BetaRunDeploymentNow': {
      const specification = await deployments.getExecutionSpecification(target);

      const run = await executeDeploymentRun({
        services: deploymentExecutionServices(input),
        scope,
        specification,
        triggerType: 'manual',
        ticket: null,
        scheduledAt: null,
      });

      if (run === null) {
        throw new ManagedHttpError(HttpStatusCode.Conflict, 'Archived deployments cannot be run');
      }

      if (run.session_id !== null) {
        input.scheduleSessionOpen({ scope, id: run.session_id });
      }

      return run;
    }
    default:
      throw new ManagedHttpError(HttpStatusCode.NotFound, 'Unknown deployment operation');
  }
}
