import { deploymentRunErrors, DeploymentRunFailureError, ManagedStoreError } from '@mechane/control-store';
import type { ControlStore, DeploymentRunError, DeploymentRunErrorType, ManagedScope } from '@mechane/control-store';
import { ManagedRuntimeError } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { waitFor } from '@mechane/utilities';
import { Duration } from 'effect';
import { ManagedHttpError } from '../managed/http-error.ts';
import { finishRecoveryBatches } from './finish-recovery.ts';

type DeliveryKey = { readonly workspaceId: string; readonly deploymentId: string; readonly scheduledAt: string };

type DeploymentExecutionSpecification = Awaited<
  ReturnType<ControlStore['managed']['deployments']['getExecutionSpecification']>
>;

type DeploymentStoreSurface = Pick<ControlStore['managed']['deployments'], 'getExecutionSpecification' | 'dispatch'> & {
  readonly runs: Pick<ControlStore['managed']['deployments']['runs'], 'createSessionRun' | 'recordFailure'>;
};

type DeploymentExecutionStore = { readonly managed: { readonly deployments: DeploymentStoreSurface } };

type DeploymentSessionValidators = {
  readonly allowedGitHostnames: ReadonlyArray<string>;
  readonly validatePinnedAgent: (pinned: Readonly<Record<string, unknown>>) => void;
  readonly validateBudgetModels: (pinned: Readonly<Record<string, unknown>>) => Promise<void> | void;
};

export type DeploymentExecutionServices = {
  readonly store: DeploymentExecutionStore;
  readonly preflightEvents: (events: unknown) => void;
  readonly sessionValidators: DeploymentSessionValidators;
  readonly scheduleSessionOpen: (target: { readonly scope: ManagedScope; readonly id: string }) => void;
};

type ExecuteDeploymentRunInput = {
  readonly services: DeploymentExecutionServices;
  readonly scope: ManagedScope;
  readonly specification: DeploymentExecutionSpecification;
  readonly triggerType: 'manual' | 'schedule';
  readonly scheduledAt: string | null;
  readonly ticket: NonNullable<Awaited<ReturnType<DeploymentStoreSurface['dispatch']['claim']>>> | null;
};

const DELIVERY_CONCURRENCY = 4;

const CANCELLED_EXECUTION_STATUSES: ReadonlySet<number> = new Set([HttpStatusCode.NotFound, HttpStatusCode.Conflict]);

function isClassifiedRunError(cause: unknown): boolean {
  const isStoreOrRunFailure = cause instanceof DeploymentRunFailureError || cause instanceof ManagedStoreError;
  const isHttpOrRuntimeFailure = cause instanceof ManagedHttpError || cause instanceof ManagedRuntimeError;

  return isStoreOrRunFailure || isHttpOrRuntimeFailure;
}

function environmentStateFailure(state: 'archived' | 'missing'): DeploymentRunFailureError {
  if (state === 'archived') {
    const errorType: DeploymentRunErrorType = 'environment_archived_error';

    return deploymentRunErrors.create(errorType, 'Environment is archived');
  }

  return deploymentRunErrors.create('environment_not_found_error', 'Environment not found');
}

export async function executeDeploymentRun({
  services,
  scope,
  specification,
  triggerType,
  scheduledAt,
  ticket,
}: ExecuteDeploymentRunInput) {
  const runs = services.store.managed.deployments.runs;

  const runBase = {
    workspaceId: scope.workspaceId,
    deploymentId: specification.deploymentId,
    creatorId: specification.creatorId,
    revision: specification.revision,
    ticket,
    agentId: specification.agentId,
    agentVersion: specification.agentVersion,
    triggerType,
    scheduledAt,
  };

  try {
    if (specification.environmentState !== 'active') {
      throw environmentStateFailure(specification.environmentState);
    }

    services.preflightEvents(specification.sessionInput.initialEvents);

    return await runs.createSessionRun({
      ...runBase,
      session: { ...specification.sessionInput, ...services.sessionValidators },
    });
  } catch (cause) {
    if (!isClassifiedRunError(cause)) {
      throw cause;
    }

    return await runs.recordFailure({ ...runBase, error: deploymentRunErrors.classify(cause) });
  }
}

async function loadActiveExecutionSpecification(
  services: DeploymentExecutionServices,
  target: { readonly scope: ManagedScope; readonly id: string },
) {
  try {
    const specification = await services.store.managed.deployments.getExecutionSpecification(target);

    if (specification.status !== 'active') {
      return null;
    }

    return specification;
  } catch (cause) {
    if (cause instanceof ManagedStoreError && CANCELLED_EXECUTION_STATUSES.has(cause.status)) {
      return null;
    }

    throw cause;
  }
}

async function deliverDeployment(services: DeploymentExecutionServices, target: DeliveryKey): Promise<void> {
  const deployments = services.store.managed.deployments;
  const ticket = await deployments.dispatch.claim(target);

  if (ticket === undefined) {
    return;
  }

  try {
    if (ticket.isWorkspaceSuspended) {
      const error: DeploymentRunError = deploymentRunErrors.classify(
        deploymentRunErrors.create('workspace_archived_error', 'Workspace is archived or suspended'),
      );

      const run = await deployments.runs.recordFailure({
        workspaceId: ticket.scope.workspaceId,
        deploymentId: ticket.deploymentId,
        creatorId: ticket.scope.principalId,
        agentId: ticket.agentId,
        agentVersion: ticket.agentVersion,
        triggerType: 'schedule',
        scheduledAt: ticket.scheduledAt,
        ticket,
        error,
      });

      if (run === null) {
        await deployments.dispatch.releaseForRetry(ticket);
      } else {
        await deployments.dispatch.complete(ticket);
      }

      return;
    }

    const specification = await loadActiveExecutionSpecification(services, {
      scope: ticket.scope,
      id: ticket.deploymentId,
    });

    if (specification === null) {
      await deployments.dispatch.cancel(ticket);

      return;
    }

    const run = await executeDeploymentRun({
      services,
      scope: ticket.scope,
      specification,
      triggerType: 'schedule',
      scheduledAt: ticket.scheduledAt,
      ticket,
    });

    if (run === null) {
      await deployments.dispatch.releaseForRetry(ticket);

      return;
    }

    await deployments.dispatch.complete(ticket);

    if (run.session_id !== null) {
      services.scheduleSessionOpen({ scope: ticket.scope, id: run.session_id });
    }
  } catch (cause) {
    await deployments.dispatch.releaseForRetry(ticket);

    throw cause;
  }
}

export async function deliverDeployments(services: DeploymentExecutionServices, maxRows: number): Promise<void> {
  const dispatch = services.store.managed.deployments.dispatch;

  await dispatch.reserve(maxRows);

  await finishRecoveryBatches({
    targets: await dispatch.pending(maxRows),
    concurrency: DELIVERY_CONCURRENCY,
    step: (key) => `deployment-${key.deploymentId}`,
    work: async (target) => {
      // The cron sweep runs once per minute. Wait outside the transaction, then claim against the durable due time.
      const remainingMs = target.eligibleAtMs - Date.now();

      if (remainingMs > 0) {
        await waitFor({ span: Duration.millis(remainingMs) });
      }

      await deliverDeployment(services, target);
    },
    failureMessage: 'Some deployment deliveries need a retry',
  });
}
