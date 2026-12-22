import { catalog, KeyUnrecognized } from '@mechane/protocol';
import { validatedOperation } from '@mechane/runtime';
import { Schema } from 'effect';
import type { ProgramService } from '../programs/service.ts';

export function createExoProgramOperation(programs: Pick<ProgramService, 'invoke'>) {
  return validatedOperation({
    operation: catalog.invokeExoProgram,
    run: async ({ caller, input }) => {
      if (caller.authKind !== 'exo_wake') throw new KeyUnrecognized({});

      const result = await programs.invoke({ ...input, tokenHash: caller.tokenHash });

      return Schema.encodeSync(catalog.invokeExoProgram.output)({ name: input.name, ...result });
    },
  });
}
