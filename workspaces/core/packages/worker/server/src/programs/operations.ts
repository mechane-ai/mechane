import { catalog, KeyMissing } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import { Option, Schema } from 'effect';
import type { ProgramService } from './service.ts';

function owner(caller: AuthCaller) {
  if (caller.principalId === null) {
    throw new KeyMissing({});
  }

  return { principalId: caller.principalId, credentialId: caller.keyId };
}

export function createProgramOperations(programs: ProgramService) {
  return {
    listPrograms: validatedOperation({
      operation: catalog.listPrograms,
      run: async ({ input, caller }) => {
        const items = await programs.list({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.listPrograms.output)({ programs: items });
      },
    }),
    showProgram: validatedOperation({
      operation: catalog.showProgram,
      run: async ({ input, caller }) => {
        const detail = await programs.show({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.showProgram.output)(detail);
      },
    }),
    listProgramRuns: validatedOperation({
      operation: catalog.listProgramRuns,
      run: async ({ input, caller }) => {
        const runs = await programs.runs({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.listProgramRuns.output)({ runs });
      },
    }),
    ...accessOperations(programs),
    ...mutationOperations(programs),
  };
}

function accessOperations(programs: ProgramService) {
  return {
    getProgramAccess: validatedOperation({
      operation: catalog.getProgramAccess,
      run: async ({ input, caller }) => {
        const access = await programs.access({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.getProgramAccess.output)(access);
      },
    }),
    configureProgramAuthor: validatedOperation({
      operation: catalog.configureProgramAuthor,
      run: async ({ input, caller }) => {
        await programs.configureAuthor({ ...input, ...owner(caller) });

        return { enabled: input.isEnabled };
      },
    }),
    configureProgramExecution: validatedOperation({
      operation: catalog.configureProgramExecution,
      run: async ({ input, caller }) => {
        await programs.configureExecution({ ...input, ...owner(caller) });

        return { enabled: input.isEnabled };
      },
    }),
  };
}

function mutationOperations(programs: ProgramService) {
  return {
    saveProgram: validatedOperation({
      operation: catalog.saveProgram,
      run: async ({ input, caller }) => {
        const parentRevision = Option.getOrNull(input.parentRevision);
        const program = await programs.save({ ...input, parentRevision, ...owner(caller) });

        return Schema.encodeSync(catalog.saveProgram.output)(program);
      },
    }),
    testProgram: validatedOperation({
      operation: catalog.testProgram,
      run: async ({ input, caller }) => {
        const result = await programs.test({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.testProgram.output)(result);
      },
    }),
    activateProgram: validatedOperation({
      operation: catalog.activateProgram,
      run: async ({ input, caller }) => {
        const program = await programs.activate({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.activateProgram.output)(program);
      },
    }),
    disableProgram: validatedOperation({
      operation: catalog.disableProgram,
      run: async ({ input, caller }) => {
        const program = await programs.disable({ ...input, ...owner(caller) });

        return Schema.encodeSync(catalog.disableProgram.output)(program);
      },
    }),
  };
}
