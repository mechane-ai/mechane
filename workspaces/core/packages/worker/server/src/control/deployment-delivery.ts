import { deploymentRunErrors, DeploymentRunFailureError, ManagedStoreError } from '@mechane/control-store';
import type { ControlStore, DeploymentRunError, DeploymentRunErrorType, ManagedScope } from '@mechane/control-store';
import { ManagedRuntimeError } from '@mechane/model-gateway';
import { HttpStatusCode } from '@mechane/records';
import { Schema } from 'effect';
import { ManagedHttpError } from '../managed/http-error.ts';
import { finishRecoveryBatches } from './finish-recovery.ts';

type DeliveryKey = { readonly workspaceId: string; readonly deploymentId: string; readonly scheduledAt: string };

type DeploymentExecutionSpecification = Awaited<
  ReturnType<ControlStore['managed']['deployments']['getExecutionSpecification']>
>;

type DeploymentStoreSurface = Pick<ControlStore['managed']['deployments'], 'getExecutionSpecification' | 'dispatch'> & {
  readonly runs: Pick<ControlStore['managed']['deployments']['runs'], 'recordSuccess' | 'recordFailure'>;
};

type DeploymentExecutionStore = {
  readonly managed: {
    readonly deployments: DeploymentStoreSurface;
    readonly sessions: Pick<ControlStore['managed']['sessions'], 'create'>;
  };
};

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

async function createDeploymentSession(
  services: DeploymentExecutionServices,
  specification: DeploymentExecutionSpecification,
): Promise<string> {
  if (specification.environmentState !== 'active') {
    throw environmentStateFailure(specification.environmentState);
  }

  services.preflightEvents(specification.sessionInput.initialEvents);

  const session = await services.store.managed.sessions.create({
    ...specification.sessionInput,
    ...services.sessionValidators,
  });

  return Schema.decodeUnknownSync(Schema.NonEmptyString)(session['id']);
}

async function tryCreateDeploymentSession(
  services: DeploymentExecutionServices,
  specification: DeploymentExecutionSpecification,
): Promise<{ readonly sessionId: string } | { readonly error: DeploymentRunError }> {
  try {
    return { sessionId: await createDeploymentSession(services, specification) };
  } catch (cause) {
    if (!isClassifiedRunError(cause)) {
      throw cause;
    }

    return { error: deploymentRunErrors.classify(cause) };
  }
}

export async function executeDeploymentRun({
  services,
  scope,
  specification,
  triggerType,
  scheduledAt,
}: ExecuteDeploymentRunInput) {
  const runs = services.store.managed.deployments.runs;

  const runBase = {
    workspaceId: scope.workspaceId,
    deploymentId: specification.deploymentId,
    creatorId: specification.creatorId,
    agentId: specification.agentId,
    agentVersion: specification.agentVersion,
    triggerType,
    scheduledAt,
  };

  const created = await tryCreateDeploymentSession(services, specification);

  if ('error' in created) {
    return await runs.recordFailure({ ...runBase, error: created.error });
  }

  return await runs.recordSuccess({ ...runBase, sessionId: created.sessionId });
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

      await deployments.runs.recordFailure({
        workspaceId: ticket.scope.workspaceId,
        deploymentId: ticket.deploymentId,
        creatorId: ticket.scope.principalId,
        agentId: ticket.agentId,
        agentVersion: ticket.agentVersion,
        triggerType: 'schedule',
        scheduledAt: ticket.scheduledAt,
        error,
      });

      await deployments.dispatch.complete(ticket);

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
    });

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
    work: (key) => deliverDeployment(services, key),
    failureMessage: 'Some deployment deliveries need a retry',
  });
}
