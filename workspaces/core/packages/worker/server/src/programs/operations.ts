import { catalog, KeyMissing } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import type { AuthCaller } from '@mechane/runtime';
import { Option, Schema } from 'effect';
import type { ProgramService } from './service.ts';

function owner(caller: AuthCaller): string {
  if (caller.principalId === null) throw new KeyMissing({});

  return caller.principalId;
}

export function createProgramOperations(programs: ProgramService) {
  return {
    listPrograms: validatedOperation({
      operation: catalog.listPrograms,
      run: async ({ input, caller }) => {
        const items = await programs.list({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.listPrograms.output)({ programs: items });
      },
    }),
    showProgram: validatedOperation({
      operation: catalog.showProgram,
      run: async ({ input, caller }) => {
        const detail = await programs.show({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.showProgram.output)(detail);
      },
    }),
    listProgramRuns: validatedOperation({
      operation: catalog.listProgramRuns,
      run: async ({ input, caller }) => {
        const runs = await programs.runs({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.listProgramRuns.output)({ runs });
      },
    }),
    ...mutationOperations(programs),
  };
}

function mutationOperations(programs: ProgramService) {
  return {
    saveProgram: validatedOperation({
      operation: catalog.saveProgram,
      run: async ({ input, caller }) => {
        const parentRevision = Option.getOrNull(input.parentRevision);
        const program = await programs.save({ ...input, parentRevision, principalId: owner(caller) });

        return Schema.encodeSync(catalog.saveProgram.output)(program);
      },
    }),
    testProgram: validatedOperation({
      operation: catalog.testProgram,
      run: async ({ input, caller }) => {
        const result = await programs.test({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.testProgram.output)(result);
      },
    }),
    activateProgram: validatedOperation({
      operation: catalog.activateProgram,
      run: async ({ input, caller }) => {
        const program = await programs.activate({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.activateProgram.output)(program);
      },
    }),
    disableProgram: validatedOperation({
      operation: catalog.disableProgram,
      run: async ({ input, caller }) => {
        const program = await programs.disable({ ...input, principalId: owner(caller) });

        return Schema.encodeSync(catalog.disableProgram.output)(program);
      },
    }),
  };
}
