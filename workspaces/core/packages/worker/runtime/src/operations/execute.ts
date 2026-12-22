import type { ControlStore } from '@mechane/control-store';
import { catalog } from '@mechane/protocol';
import type { RuntimeConfiguration } from '../config.ts';
import { isInstallationAdministrator } from './auth/admission.ts';
import type { AuthenticationConfiguration } from './auth/configuration.ts';
import { createAuthOperations } from './auth/operations.ts';
import { createConfigurationOperations } from './configuration/configuration.ts';
import { createReviewClientOperations } from './configuration/review-client.ts';
import type { ConfigurationOperationsInput } from './configuration/types.ts';
import { createSharingOperations } from './sharing/operations.ts';
import type { NamedOperationContext, OperationHandlers } from './types.ts';
import { validatedOperation } from './validated-operation.ts';

export type OperationExecutorOptions = Pick<
  ConfigurationOperationsInput,
  'deliverExoWake' | 'isRecoveryIssuer' | 'sessions'
> & {
  readonly exoImports: Pick<
    OperationHandlers,
    'reviewExoImports' | 'installExoImport' | 'reviewExoPairing' | 'approveExoPairing'
  >;
  readonly exoRuns: Pick<OperationHandlers, 'startExoRun' | 'cancelExoRun' | 'invokeExoProgram'>;
  readonly programs: Pick<
    OperationHandlers,
    | 'listPrograms'
    | 'showProgram'
    | 'listProgramRuns'
    | 'getProgramAccess'
    | 'configureProgramAuthor'
    | 'configureProgramExecution'
    | 'saveProgram'
    | 'testProgram'
    | 'activateProgram'
    | 'disableProgram'
  >;
  readonly mcpConnections: Pick<
    OperationHandlers,
    'listMcpConnections' | 'authorizeMcpConnection' | 'disconnectMcpConnection' | 'readMcpConnection'
  >;
  readonly deliverRoutine: (workspaceId: string, routineId: string, occurrenceId: string) => Promise<void>;
  readonly store: ControlStore;
  readonly configuration: RuntimeConfiguration;
  readonly authentication: AuthenticationConfiguration;
  readonly health: () => typeof catalog.health.output.Encoded;
  readonly readiness: () => Promise<typeof catalog.readiness.output.Encoded>;
};

export function createOperationExecutor(options: OperationExecutorOptions) {
  const { store, configuration, authentication } = options;

  const handlers: OperationHandlers = {
    ...options.exoImports,
    ...options.exoRuns,
    ...options.mcpConnections,
    ...options.programs,
    ...createSharingOperations({ store, authentication }),
    ...createReviewClientOperations({ store, authentication }),
    ...createAuthOperations({ store, configuration: authentication }),
    ...createConfigurationOperations({
      sessions: options.sessions,
      deliverRoutine: options.deliverRoutine,
      deliverExoWake: options.deliverExoWake,
      isRecoveryIssuer: options.isRecoveryIssuer,
      store,
      configuration,
      isInstallationAdministrator: async (principalId) =>
        await isInstallationAdministrator({ store, configuration: authentication, principalId }),
    }),
    health: validatedOperation({ operation: catalog.health, run: async () => options.health() }),
    readiness: validatedOperation({ operation: catalog.readiness, run: async () => await options.readiness() }),
  };

  return async function executeOperation({
    name,
    input,
    caller,
    ...requestContext
  }: NamedOperationContext): Promise<unknown> {
    return await handlers[name]({ input, caller, ...requestContext });
  };
}
