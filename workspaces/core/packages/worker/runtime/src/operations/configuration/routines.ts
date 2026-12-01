import { catalog } from '@mechane/protocol';
import { requireAuthenticated, validatedOperation } from '../validated-operation.ts';
import type { ConfigurationOperationsInput } from './types.ts';

export function createRoutineOperations({ store, deliverRoutine }: ConfigurationOperationsInput) {
  const routines = store.managed.routines;

  return {
    listRoutines: validatedOperation({
      operation: catalog.listRoutines,
      run: ({ input, caller }) => routines.list({ ...input, principalId: requireAuthenticated(caller).principalId }),
    }),
    createRoutine: validatedOperation({
      operation: catalog.createRoutine,
      run: ({ input, caller }) => routines.create({ ...input, principalId: requireAuthenticated(caller).principalId }),
    }),
    showRoutine: validatedOperation({
      operation: catalog.showRoutine,
      run: ({ input, caller }) => routines.show({ ...input, principalId: requireAuthenticated(caller).principalId }),
    }),
    pauseRoutine: validatedOperation({
      operation: catalog.pauseRoutine,
      run: ({ input, caller }) =>
        routines.setPaused({ ...input, principalId: requireAuthenticated(caller).principalId, isPaused: true }),
    }),
    resumeRoutine: validatedOperation({
      operation: catalog.resumeRoutine,
      run: ({ input, caller }) =>
        routines.setPaused({ ...input, principalId: requireAuthenticated(caller).principalId, isPaused: false }),
    }),
    runRoutine: validatedOperation({
      operation: catalog.runRoutine,
      run: async ({ input, caller }) => {
        const target = { ...input, principalId: requireAuthenticated(caller).principalId };

        await routines.run(target);
        await deliverRoutine(input.workspaceId, input.routineId, input.occurrenceId);

        return await routines.show(target);
      },
    }),
  };
}
